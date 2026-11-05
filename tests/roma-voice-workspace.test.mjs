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
  assert.doesNotMatch(workspace, /requestVoiceTranscription/)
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

test('Voice transcribes through the local native bridge and obtains its own local token if the hidden chat is not signed in', async () => {
  const [workspace, main] = await Promise.all([
    read('../src/renderer/src/lib/components/RomaVoiceWorkspace.svelte'),
    read('../src/main/index.ts')
  ])

  assert.match(workspace, /window\.electronAPI\.transcribeLocalVoice/)
  assert.match(workspace, /await audio\.arrayBuffer\(\),\s*undefined/)
  assert.doesNotMatch(workspace, /requestVoiceTranscription/)
  assert.match(main, /api\/v1\/auths\/signin/)
  assert.match(main, /email:\s*'admin@localhost'/)
  assert.match(main, /localOnly/)
})

test('Voice settings expose an explicit audio-file picker and show the chosen filename', async () => {
  const workspace = await read('../src/renderer/src/lib/components/RomaVoiceWorkspace.svelte')

  assert.match(workspace, /Выбрать аудиофайл/)
  assert.match(workspace, /sampleInput\?\.click\(\)/)
  assert.match(workspace, /sampleFile\.name/)
})

test('Voice records, previews, and safely cleans up a personal voice sample', async () => {
  const workspace = await read('../src/renderer/src/lib/components/RomaVoiceWorkspace.svelte')

  assert.match(workspace, /startSampleRecording/)
  assert.match(workspace, /stopSampleRecording/)
  assert.match(workspace, /sampleRecorder/)
  assert.match(workspace, /SAMPLE_MIN_DURATION_MS/)
  assert.match(workspace, /SAMPLE_MAX_DURATION_MS/)
  assert.match(workspace, /Записать образец/)
  assert.match(workspace, /Остановить запись/)
  assert.match(workspace, /Прослушать образец/)
  assert.match(workspace, /sampleElapsedSeconds/)
  assert.match(workspace, /Запись: \{sampleElapsedSeconds\} сек\./)
  assert.match(workspace, /URL\.revokeObjectURL\(samplePreviewUrl\)/)
  assert.match(workspace, /stopSampleRecording\(true\)/)
})

test('Voice records a personal sample with a supported codec and converts WebM to WAV', async () => {
  const workspace = await read('../src/renderer/src/lib/components/RomaVoiceWorkspace.svelte')

  assert.match(workspace, /getSampleRecorderMimeType/)
  assert.match(workspace, /audio\/webm;codecs=opus/)
  assert.match(workspace, /audioBufferToWav/)
  assert.match(workspace, /decodeAudioData/)
  assert.doesNotMatch(workspace, /Этот браузер не поддерживает запись OGG/)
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
