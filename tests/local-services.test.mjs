import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('local service launcher permits only the IPv4 loopback address', async () => {
  const { isLoopbackOnly, getServiceCommand } = await import('../scripts/local-service.mjs')

  assert.equal(isLoopbackOnly('127.0.0.1'), true)
  assert.equal(isLoopbackOnly('localhost'), false)
  assert.equal(isLoopbackOnly('0.0.0.0'), false)
  assert.equal(isLoopbackOnly('192.168.1.10'), false)
  assert.deepEqual(getServiceCommand('C:/tools/vision/python.exe', 'C:/app/yolo-service.py'), {
    command: 'C:/tools/vision/python.exe',
    args: ['C:/app/yolo-service.py']
  })
})

test('desktop launcher leaves vision and F5-TTS to their workspace instead of delaying the window', async () => {
  const source = await readFile(new URL('../scripts/dev.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /await startVisionService\(\)/)
  assert.doesNotMatch(source, /await startF5Service\(\)/)
  assert.match(source, /ROMAWEBUI_EXTERNAL_BACKEND: '1'/)
})

test('desktop launcher stops only the companion services it started when Electron closes normally', async () => {
  const source = await readFile(new URL('../scripts/dev.mjs', import.meta.url), 'utf8')

  assert.match(source, /const stopManagedServices = async \(\) =>/)
  assert.match(source, /child\.on\('exit',[\s\S]*stopManagedServices\(\)/)
  assert.match(source, /\[backendProcess, ttsProcess, knowledgeProcess\]/)
})
