import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('local chat speech uses the bundled local Piper engine instead of Windows SAPI or a cloud service', async () => {
  const [main, preload, content, ttsServer] = await Promise.all([
    readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url), 'utf8'),
    readFile(new URL('../scripts/piper-tts-server.mjs', import.meta.url), 'utf8')
  ])

  assert.match(main, /ipcMain\.handle\('speech:speak'/)
  assert.match(main, /piper-tts\.py/)
  assert.match(main, /audioBase64/)
  assert.match(main, /'--output', '-'/)
  assert.match(main, /encoding: 'buffer'/)
  assert.doesNotMatch(main, /piper-last-error\.log|piper-startup-check\.json/)
  assert.doesNotMatch(main, /SAPI\.SpVoice/)
  assert.match(main, /speech:speak.*characterCount/s)
  assert.match(preload, /speakText/)
  assert.match(content, /payload\.type === 'speech:speak'/)
  assert.match(content, /electronAPI\.speakText/)
  assert.match(ttsServer, /createServer/)
  assert.match(ttsServer, /\/speak/)
  assert.match(ttsServer, /piper-tts\.py/)
})

test('local Piper helper synthesizes Russian speech into a WAV file', async () => {
  const helper = await readFile(new URL('../scripts/piper-tts.py', import.meta.url), 'utf8')

  assert.match(helper, /from piper import PiperVoice/)
  assert.match(helper, /ru_RU-ruslan-medium\.onnx/)
  assert.match(helper, /synthesize_wav/)
  assert.match(helper, /--output/)
  assert.match(helper, /sys\.stdout\.buffer\.write/)
})

test('the embedded chat plays Piper WAV audio and stops a previous reply before starting another one', async () => {
  const contentPreload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.match(contentPreload, /const audioUrl = URL\.createObjectURL\(audioBlob\)/)
  assert.match(contentPreload, /const audio = new Audio\(audioUrl\)/)
  assert.match(contentPreload, /activeSpeechAudio\?\.pause\(\)/)
  assert.match(contentPreload, /http:\/\/127\.0\.0\.1:8091\/speak/)
  assert.match(contentPreload, /await response\.blob\(\)/)
})

test('the local chat enables Russian Whisper transcription and intercepts read-aloud controls', async () => {
  const [backend, mainUtils, contentPreload] = await Promise.all([
    readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  ])

  for (const source of [backend, mainUtils]) {
    assert.match(source, /WHISPER_MODEL: 'base'/)
    assert.match(source, /WHISPER_LANGUAGE: 'ru'/)
  }

  assert.match(contentPreload, /attachLocalSpeechControls/)
  assert.match(contentPreload, /requestDesktopSpeech/)
  assert.match(contentPreload, /read aloud|озвуч|прочитать/i)
  assert.match(contentPreload, /role="listitem"/)
})

test('voice conversation exposes cancellable local speech and transcription commands', async () => {
  const [main, preload] = await Promise.all([
    readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8')
  ])

  assert.match(main, /ipcMain\.handle\('voice:transcribe'/)
  assert.match(main, /ipcMain\.handle\('speech:stop'/)
  assert.match(main, /let speechProcess/)
  assert.match(preload, /transcribeVoice/)
  assert.match(preload, /stopSpeaking/)
})

test('voice conversation preserves the recorder audio format for Whisper', async () => {
  const [main, preload, contentPreload] = await Promise.all([
    readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  ])

  assert.match(contentPreload, /const mimeType = audio\.type/)
  assert.match(preload, /mimeType\?: string/)
  assert.match(main, /audioMimeType\?: string/)
  assert.match(main, /filenameExtension/)
  assert.match(main, /Content-Type.*audioFormat\.mimeType/)
})

test('voice conversation reads its local Whisper result without the webview reply bridge', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /new FormData\(\)/)
  assert.match(contentPreload, /fetch\('\/api\/v1\/audio\/transcriptions'/)
  assert.match(contentPreload, /transcribeVoiceConversationAudio/)
})

test('voice conversation accepts the Open WebUI composer when chat-input is the field itself', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /'#chat-input, #chat-input \[contenteditable="true"\]/)
})

test('voice conversation records until speech is followed by silence', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /toggleVoiceConversation/)
  assert.match(contentPreload, /stopVoiceConversation/)
  assert.match(contentPreload, /MediaRecorder/)
  assert.match(contentPreload, /SILENCE_DURATION_MS\s*=\s*1200/)
  assert.match(contentPreload, /transcribeVoiceConversationAudio/)
  assert.match(contentPreload, /Слушаю/)
  assert.match(contentPreload, /Говорю/)
  assert.match(contentPreload, /position:\s*'fixed'/)
})

test('voice conversation sends a turn and speaks each completed assistant response once', async () => {
  const [content, contentPreload] = await Promise.all([
    readFile(new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  ])

  assert.match(content, /requestData\.type === 'voice:transcribe'/)
  assert.match(content, /requestData\.type === 'speech:speak'/)
  assert.match(content, /requestData\.type === 'speech:stop'/)
  assert.match(contentPreload, /submitVoicePrompt/)
  assert.match(contentPreload, /waitForAssistantResponse/)
  assert.match(contentPreload, /lastSpokenMessageId/)
  assert.match(contentPreload, /resumeVoiceConversation/)
})

test('voice conversation sends replies to the local Piper service instead of Chromium speech', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /const requestDesktopSpeech =/)
  assert.match(contentPreload, /fetch\('http:\/\/127\.0\.0\.1:8091\/speak'/)
  assert.match(contentPreload, /await requestDesktopSpeech\(answer\.text\)/)
  assert.doesNotMatch(contentPreload, /new SpeechSynthesisUtterance\(text\)/)
})

test('voice conversation submits the Open WebUI chat form instead of relying on a synthetic Enter key', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /composer\.closest<HTMLFormElement>\('form'\)/)
  assert.match(contentPreload, /chatForm\.requestSubmit\(\)/)
})

test('voice conversation waits for the rich-text input state before submitting its form', async () => {
  const contentPreload = await readFile(
    new URL('../src/preload/content-preload.ts', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /await new Promise<void>\(\(resolve\) => requestAnimationFrame\(\(\) => resolve\(\)\)\)/)
})
