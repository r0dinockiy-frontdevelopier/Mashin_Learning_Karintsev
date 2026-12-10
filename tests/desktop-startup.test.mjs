import assert from 'node:assert/strict'
import test from 'node:test'
import { activateDesktop, desktopPipe, listenForDesktopActivation, startDesktop } from '../scripts/desktop-startup.mjs'
import { once } from 'node:events'

function deferred() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

test('desktop opens immediately while the backend and speech service are still loading', async () => {
  const backend = deferred()
  const speech = deferred()
  const events = []
  const window = { pid: 123 }
  const startup = startDesktop({
    openWindow: () => { events.push('window'); return window },
    prepareBackend: () => { events.push('backend'); return backend.promise },
    prepareSpeech: () => { events.push('speech'); return speech.promise },
    prepareKnowledge: () => { events.push('knowledge') },
    onError: (name, error) => { throw error },
    signal: new AbortController().signal
  })
  assert.equal(startup.child, window)
  assert.deepEqual(events, ['window'])
  await Promise.resolve()
  assert.ok(events.includes('backend'))
  assert.ok(events.includes('speech'))
  assert.ok(!events.includes('knowledge'))
  backend.resolve()
  speech.resolve()
  await startup.background
  assert.equal(events.at(-1), 'knowledge')
})

test('background failures leave the desktop window open and report each unavailable service', async () => {
  const errors = []
  const startup = startDesktop({
    openWindow: () => 'opened',
    prepareBackend: async () => { throw new Error('backend unavailable') },
    prepareSpeech: async () => { throw new Error('speech unavailable') },
    prepareKnowledge: () => assert.fail('knowledge must wait for a healthy backend'),
    onError: (name, error) => errors.push([name, error.message]),
    signal: new AbortController().signal
  })
  await startup.background
  assert.equal(startup.child, 'opened')
  assert.deepEqual(errors.sort(), [
    ['backend', 'backend unavailable'], ['speech', 'speech unavailable']
  ])
})

test('closing the window while the backend loads prevents later knowledge preparation', async () => {
  const backend = deferred()
  const controller = new AbortController()
  const startup = startDesktop({
    openWindow: () => 'opened',
    prepareBackend: () => backend.promise,
    prepareSpeech: async () => {},
    prepareKnowledge: () => assert.fail('must not start a service after shutdown'),
    onError: () => assert.fail('shutdown is not a startup failure'),
    signal: controller.signal
  })
  await Promise.resolve()
  controller.abort()
  backend.resolve()
  await startup.background
})

test('a failed window launch never starts background services', () => {
  const unexpected = () => assert.fail('must not start services without a window')
  assert.throws(() => startDesktop({
    openWindow: () => { throw new Error('Electron not installed') },
    prepareBackend: unexpected, prepareSpeech: unexpected, prepareKnowledge: unexpected,
    onError: unexpected, signal: new AbortController().signal
  }), /Electron not installed/)
})

test('a second shortcut restores the existing desktop through its local pipe', async () => {
  const pipe = desktopPipe(`launcher-test-${process.pid}-${Date.now()}`)
  let restored = 0
  const server = listenForDesktopActivation(pipe, () => { restored++ })
  try {
    await once(server, 'listening')
    assert.equal(await activateDesktop(pipe), true)
    assert.equal(restored, 1)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
  assert.equal(await activateDesktop(pipe), false)
})
