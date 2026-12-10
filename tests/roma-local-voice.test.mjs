import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'

test('Voice sends its own conversation to the local Qwen API', async (t) => {
  const { requestLocalVoiceReply } = await import('../src/main/roma-voice.ts')
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    requests.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks)) })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(req.url.endsWith('/signin')
      ? { token: 'test-session' }
      : { choices: [{ message: { content: '  Казань.  ' } }] }))
  })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}`
  const messages = [
    { role: 'user', content: 'Расскажи про КНИТУ' },
    { role: 'assistant', content: 'Это университет.' },
    { role: 'user', content: 'В каком он городе?' }
  ]
  assert.deepEqual(await requestLocalVoiceReply(url, messages), { text: 'Казань.' })
  assert.deepEqual(requests.map(({ path }) => path), ['/api/v1/auths/signin', '/api/chat/completions'])
  assert.equal(requests[1].auth, 'Bearer test-session')
  assert.equal(requests[1].body.model, 'Qwen')
  assert.equal(requests[1].body.stream, false)
  assert.deepEqual(requests[1].body.messages, messages)
  await assert.rejects(requestLocalVoiceReply(url, [{ role: 'system', content: 'test' }]), /голосовой/i)
  await assert.rejects(requestLocalVoiceReply('https://example.com', messages), /локальн/i)
  assert.equal(requests.length, 2)
})
