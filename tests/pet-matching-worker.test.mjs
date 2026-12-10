import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import fs from 'node:fs/promises'

test('real worker imports and matches independent synthetic Ozon/WB catalogs', async () => {
  const { PetMatchingClient } = await import('../src/main/pet-matching.ts')
  const client = new PetMatchingClient({
    python: process.env.PET_MATCH_PYTHON || path.join(process.env.APPDATA, 'open-webui', 'python', 'python.exe'),
    script: path.resolve('scripts/pet_matching/worker.py')
  })
  const folder = 'scripts/pet_matching/assets/marketplaces'
  const catalogs = []
  for (const marketplace of ['ozon', 'wb']) {
    const filename = `${marketplace}-synthetic.csv`
    const raw = await fs.readFile(path.join(folder, filename))
    const catalog = await client.run({ action: 'import', filename, data: raw.toString('base64') })
    catalogs.push(catalog.products)
  }
  assert.deepEqual(catalogs.map(p => p.length), [240, 256])
  const result = await client.run({ action: 'match', left: catalogs[0], right: catalogs[1] })
  const evaluated = JSON.parse(await fs.readFile(path.join(folder, 'evaluation.json'), 'utf8'))
  assert.equal(result.rows.length, 240)
  assert.deepEqual(result.summary, {
    match: evaluated.catalogMatching.automaticMatches,
    review: evaluated.catalogMatching.review,
    unmatched: evaluated.catalogMatching.unmatched
  })
  const output = await client.run({ action: 'export', rows: result.rows })
  assert.equal(output.csv.trim().split(/\r?\n/).length, 241)
})

test('real Python worker supports demo, inference and export without a network service', async () => {
  const { PetMatchingClient } = await import('../src/main/pet-matching.ts')
  const client = new PetMatchingClient({
    python: process.env.PET_MATCH_PYTHON || path.join(process.env.APPDATA, 'open-webui', 'python', 'python.exe'),
    script: path.resolve('scripts/pet_matching/worker.py')
  })
  const demo = await client.run({ action: 'demo' })
  assert.equal(demo.left.products.length, 13)
  const result = await client.run({ action: 'match', left: demo.left.products, right: demo.right.products })
  assert.equal(result.rows.length, 13)
  assert.ok(result.summary.match > 0)
  assert.ok(result.summary.review > 0)
  assert.ok(result.summary.unmatched > 0)
  const output = await client.run({ action: 'export', rows: result.rows })
  assert.ok(output.csv.startsWith('\ufeff'))
  assert.match(output.csv, /Название A/)
  await assert.rejects(client.run({ action: 'import', filename: 'bad.csv', data: Buffer.from('price\n1').toString('base64') }), /Название/)
})

test('worker failure is a readable error and does not leave an unresolved request', async () => {
  const { PetMatchingClient } = await import('../src/main/pet-matching.ts')
  const client = new PetMatchingClient({ python: 'does-not-exist-romaai', script: 'missing.py' })
  await assert.rejects(client.run({ action: 'status' }), /Python|сопоставления/)
})
