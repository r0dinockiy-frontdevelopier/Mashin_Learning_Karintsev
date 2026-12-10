import assert from 'node:assert/strict'
import test from 'node:test'
import { ensureDockerServices } from '../scripts/docker-startup.mjs'

test('Docker is not touched when the required local services are already reachable', async () => {
  await ensureDockerServices({ ports: [55432, 11434], reachable: async () => true,
    run: () => assert.fail('must preserve an already running local service') })
})

test('cold startup opens Docker and starts only containers publishing the configured service ports', async () => {
  const calls = []
  let started = false
  let engine = false
  const inventory = [
    { id: 'a'.repeat(64), name: '/openwebui-postgres', running: false, ports: { '5432/tcp': [{ HostPort: '55432' }] } },
    { id: 'b'.repeat(64), name: '/ollama', running: false, ports: { '11434/tcp': [{ HostPort: '11434' }] } },
    { id: 'c'.repeat(64), name: '/unrelated', running: false, ports: { '80/tcp': [{ HostPort: '9000' }] } }
  ]
  await ensureDockerServices({
    ports: [55432, 11434], reachable: async () => started,
    sleep: async () => {}, log: () => {},
    run: async (args) => {
      calls.push(args)
      if (args[0] === 'info') { if (!engine) throw new Error('daemon stopped'); return '29.9.2' }
      if (args[0] === 'desktop') { engine = true; return '' }
      if (args[0] === 'container') return inventory.map((item) => item.id).join('\n')
      if (args[0] === 'inspect') return inventory.map((item) => JSON.stringify(item)).join('\n')
      if (args[0] === 'start') { started = true; return '' }
      assert.fail('unexpected Docker operation')
    }
  })
  assert.deepEqual(calls.find((args) => args[0] === 'desktop'), ['desktop', 'start', '--detach'])
  assert.deepEqual(calls.find((args) => args[0] === 'start'), ['start', 'a'.repeat(64), 'b'.repeat(64)])
})

test('a missing configured container is reported without creating or replacing any database', async () => {
  const commands = []
  await assert.rejects(ensureDockerServices({
    ports: [55432], reachable: async () => false, log: () => {},
    run: async (args) => { commands.push(args[0]); return args[0] === 'info' ? '29.9.2' : '' }
  }), /55432/)
  assert.deepEqual(commands, ['info', 'container'])
})
