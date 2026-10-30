import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('RomaAI Voice uses a transcript-free reactive microphone surface', async () => {
  const workspace = await read('../src/renderer/src/lib/components/RomaVoiceWorkspace.svelte')

  assert.match(workspace, /MediaRecorder/)
  assert.match(workspace, /AudioContext/)
  assert.match(workspace, /data-voice-phase/)
  assert.match(workspace, /pulse/)
  assert.match(workspace, /uploadF5Voice/)
  assert.doesNotMatch(workspace, /\{transcript\}/)
  assert.match(workspace, /Микрофон недоступен/)
  assert.match(workspace, /Пустой ответ распознавания/)
  assert.match(workspace, /onDestroy/)
  assert.match(workspace, /SILENCE_DURATION_MS/)
  assert.match(workspace, /stopInput\(\)/)
  assert.match(workspace, /stopOutput\(\)/)
  assert.doesNotMatch(workspace, /127\.0\.0\.1:8091\/speak/)
  assert.match(workspace, /transcribeLocalVoice/)
  assert.match(workspace, /speakText/)
  assert.match(workspace, /NO_SPEECH_TIMEOUT_MS/)
  assert.match(workspace, /AbortController/)
})

test('Voice sends its turn through the already authenticated local chat', async () => {
  const [guest, content, preload] = await Promise.all([
    read('../src/preload/content-preload.ts'),
    read('../src/renderer/src/lib/components/Main/Connections/Content.svelte'),
    read('../src/preload/index.ts')
  ])

  assert.match(guest, /roma:voice-turn/)
  assert.match(guest, /roma:voice-turn-result/)
  assert.match(guest, /setChatComposerText/)
  assert.match(guest, /waitForAssistantResponse/)
  assert.match(content, /bindVoiceTurnWebview/)
  assert.match(content, /roma:voice-turn-result/)
  assert.match(content, /Чат ещё загружается/)
  assert.match(content, /persist:connection-local/)
  assert.match(content, /webviewReady/)
  assert.match(preload, /transcribeLocalVoice/)
  assert.match(preload, /voice:transcribe-local/)
  assert.match(preload, /getF5Status/)
  assert.match(preload, /installF5/)
})

test('the local Open WebUI guest relays its sign-in token before native Voice starts transcription', async () => {
  const [guest, content, main] = await Promise.all([
    read('../src/preload/content-preload.ts'),
    read('../src/renderer/src/lib/components/Main/Connections/Content.svelte'),
    read('../src/main/index.ts')
  ])

  assert.match(guest, /relayLocalAuthToken/)
  assert.match(guest, /type: 'token:update'/)
  assert.match(guest, /localStorage\.getItem\('token'\)/)
  assert.match(content, /connId !== 'local'/)
  assert.match(main, /name="language"/)
  assert.match(main, /'ru'/)
})

test('F5 status does not report a stale non-F5 Python service as ready', async () => {
  const [main, service] = await Promise.all([
    read('../src/main/index.ts'),
    read('../scripts/f5-tts-service.py')
  ])

  assert.match(main, /payload\?\.ready && payload\?\.f5Installed/)
  assert.match(service, /"f5Installed"/)
  assert.match(service, /find_spec\("f5_tts"\)/)
})
