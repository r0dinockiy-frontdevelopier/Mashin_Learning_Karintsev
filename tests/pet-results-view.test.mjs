import assert from 'node:assert/strict'
import test from 'node:test'

const rows = ['match', 'accepted', 'review', 'unmatched', 'rejected'].map((status, i) => ({
  leftId: `A-${i}`,
  leftTitle: `Корм для кошек ${i}`,
  rightId: `B-${i}`,
  rightTitle: `Товар каталога B ${i}`,
  status
}))

test('result filters include manual decisions in their summary groups', async () => {
  const helper = await import('../src/renderer/src/lib/roma/pet-results.ts').catch(() => ({}))
  assert.equal(typeof helper.getPetResultPage, 'function', 'Results view helper is missing')
  assert.deepEqual(
    helper.getPetResultPage(rows, 'match', '', 1).rows.map((r) => r.status),
    ['match', 'accepted']
  )
  assert.deepEqual(
    helper.getPetResultPage(rows, 'unmatched', '', 1).rows.map((r) => r.status),
    ['unmatched', 'rejected']
  )
  assert.deepEqual(
    helper.getPetResultPage(rows, 'accepted', '', 1).rows.map((r) => r.status),
    ['accepted']
  )
  assert.equal(helper.getPetResultPage(rows, 'review', '', 1).total, 1)
})

test('results search combines both titles and identifiers with the active filter', async () => {
  const { getPetResultPage } = await import('../src/renderer/src/lib/roma/pet-results.ts')
  assert.equal(getPetResultPage(rows, 'all', '  КОШЕК  ', 1).total, 5)
  assert.deepEqual(
    getPetResultPage(rows, 'match', 'b-1', 1).rows.map((r) => r.leftId),
    ['A-1']
  )
  assert.equal(getPetResultPage(rows, 'review', 'b-1', 1).total, 0)
})

test('pagination bounds long catalogs and clamps after a filter or decision', async () => {
  const { getPetResultPage } = await import('../src/renderer/src/lib/roma/pet-results.ts')
  const many = Array.from({ length: 240 }, (_, i) => ({ ...rows[0], leftId: `item-${i}` }))
  const page = getPetResultPage(many, 'all', '', 12)
  assert.equal(page.rows.length, 20)
  assert.deepEqual(
    [page.page, page.pages, page.start, page.end, page.total],
    [12, 12, 221, 240, 240]
  )
  const smaller = getPetResultPage(many.slice(0, 21), 'all', '', 12)
  assert.deepEqual([smaller.page, smaller.start, smaller.end], [2, 21, 21])
  assert.deepEqual(getPetResultPage([], 'all', '', 12), {
    rows: [],
    total: 0,
    page: 1,
    pages: 1,
    start: 0,
    end: 0
  })
  assert.equal(many.length, 240, 'Viewing must not mutate the source results')
})
