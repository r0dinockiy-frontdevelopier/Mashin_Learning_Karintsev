import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

test('changing the global embedding model is allowed only with fully inventoried bundled files', async () => {
  const { canSwitchBundledEmbedding } = await import('../scripts/provision-rag.mjs')
  const previous = { RAG_EMBEDDING_ENGINE: '', RAG_EMBEDDING_MODEL: 'sentence-transformers/all-MiniLM-L6-v2' }
  const bundled = { id: 'old', name: 'RomaWebUI: локальная база знаний' }
  const file = { id: 'file-a', filename: 'knrtu.md' }
  const list = { items: [bundled], total: 1 }
  const files = [{ items: [file], total: 1 }]

  assert.equal(canSwitchBundledEmbedding(previous, list, files, 1), true)
  assert.equal(canSwitchBundledEmbedding(previous, list, files, 2), false)
  assert.equal(canSwitchBundledEmbedding(previous, { items: [bundled], total: 2 }, files, 1), false)
  assert.equal(canSwitchBundledEmbedding(previous, { items: [{ id: 'user', name: 'Учёба' }], total: 1 }, files, 1), false)
  assert.equal(canSwitchBundledEmbedding(previous, list, [{ items: [{ ...file, filename: 'notes.txt' }], total: 1 }], 1), false)
  assert.equal(canSwitchBundledEmbedding({ ...previous, RAG_EMBEDDING_ENGINE: 'openai' }, list, files, 1), false)
})

test('provisioning builds a fresh Qwen3 collection and leaves the previous index intact', async (t) => {
  const knowledge = [{ id: 'old', name: 'RomaWebUI: локальная база знаний' }]
  const oldFiles = [{ id: 'old-file', filename: 'knrtu.md' }]
  const newFiles = []
  let settings = { RAG_EMBEDDING_ENGINE: '', RAG_EMBEDDING_MODEL: 'sentence-transformers/all-MiniLM-L6-v2' }
  let model
  const server = createServer(async (request, response) => {
    const route = new URL(request.url, 'http://127.0.0.1').pathname
    const bytes = []
    for await (const chunk of request) bytes.push(chunk)
    const body = Buffer.concat(bytes).toString()
    const methods = {
      '/api/v1/auths/signin': () => ({ token: 'local-test' }),
      '/api/v1/knowledge/': () => ({ total: knowledge.length, items: knowledge }),
      '/api/v1/knowledge/old/files': () => ({ total: oldFiles.length, items: oldFiles }),
      '/api/v1/knowledge/new/files': () => ({ total: newFiles.length, items: newFiles }),
      '/api/v1/files/count': () => oldFiles.length + newFiles.length,
      '/api/v1/retrieval/embedding': () => settings,
      '/api/embed': () => ({ embeddings: [Array(2560).fill(0.1)] }),
      '/api/v1/retrieval/embedding/update': () => (settings = JSON.parse(body)),
      '/api/v1/knowledge/create': () => {
        const collection = { id: 'new', name: JSON.parse(body).name }
        knowledge.push(collection)
        return collection
      },
      '/api/v1/files/': () => {
        const file = { id: `new-${newFiles.length}`, filename: body.match(/filename="([^"]+)"/)?.[1] }
        newFiles.push(file)
        return file
      },
      '/api/v1/models/model': () => ({ id: 'Qwen', params: {}, meta: { knowledge: [{ id: 'old' }, { id: 'custom-model-knowledge' }] } }),
      '/api/v1/models/model/update': () => (model = JSON.parse(body)),
      '/api/v1/configs/models': () => ({})
    }
    response.setHeader('content-type', 'application/json')
    if (request.method === 'DELETE') {
      response.writeHead(405).end('{}')
    } else if (methods[route]) {
      response.end(JSON.stringify(methods[route]()))
    } else if (/^\/api\/v1\/files\/new-\d+\/process\/status$/.test(route)) {
      response.end(JSON.stringify({ status: 'completed' }))
    } else {
      response.writeHead(404).end('{}')
    }
  })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const port = server.address().port
  settings.ollama_config = { url: `http://127.0.0.1:${port}` }
  const script = fileURLToPath(new URL('../scripts/provision-rag.mjs', import.meta.url))
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, WEBUI_PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let errorOutput = ''
  child.stderr.on('data', (chunk) => { errorOutput += chunk })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, errorOutput)
  assert.equal(settings.RAG_EMBEDDING_MODEL, 'qwen3-embedding:4b')
  assert.deepEqual(newFiles.map(({ filename }) => filename), ['knrtu.md', 'kazan-landmarks.md', 'udmurtia.md'])
  assert.deepEqual(model.meta.knowledge.map(({ id }) => id), ['custom-model-knowledge', 'new'])
  assert.equal(oldFiles.length, 1)
})
