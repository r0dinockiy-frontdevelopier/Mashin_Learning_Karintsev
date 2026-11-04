import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('voice studio keeps Piper as default and requires consent before saving a reference voice', async () => {
  const source = await readFile(new URL('../src/renderer/src/VoiceStudio.svelte', import.meta.url), 'utf8')

  assert.match(source, /Piper/)
  assert.match(source, /Мой голос/)
  assert.match(source, /согласие/iu)
  assert.match(source, /type="checkbox"/)
  assert.match(source, /upload/)
  assert.match(source, /deleteVoice/)
})

test('desktop bridge keeps selected F5 voice local and returns concise playback errors', async () => {
  const main = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  const preload = await readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8')
  const contentPreload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  const connectionContent = await readFile(
    new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url),
    'utf8'
  )

  assert.match(main, /f5:speak/)
  assert.match(main, /f5:settings:set/)
  assert.match(main, /\$\{F5_URL\}\/settings/)
  assert.match(main, /startF5Service/)
  assert.match(main, /Не удалось подготовить локальный голосовой ответ/)
  assert.match(preload, /openVoiceStudio/)
  assert.match(contentPreload, /getF5Settings/)
  assert.match(contentPreload, /falling back to Piper/)
  assert.match(connectionContent, /requestData\.type === 'f5Speak'/)
  assert.match(connectionContent, /f5Speak\?\.\(requestData\.text\)/)
})

test('chat composer exposes one local voice panel with narrow F5 bridge events', async () => {
  const desktopPreload = await readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8')
  const contentPreload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  const connectionContent = await readFile(
    new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url),
    'utf8'
  )

  assert.match(contentPreload, /attachChatVoiceSettings/)
  assert.match(contentPreload, /data-roma-chat-voice-settings/)
  assert.match(contentPreload, /getF5Settings/)
  assert.match(contentPreload, /setF5Voice/)
  assert.match(contentPreload, /Подтверждаю согласие/)
  assert.match(desktopPreload, /getF5Voices/)
  assert.match(desktopPreload, /uploadF5Voice/)
  assert.match(connectionContent, /requestData\.type === 'setF5Voice'/)
  assert.match(connectionContent, /setF5Voice\?\.\(requestData\.voiceId \?\? null\)/)
  assert.doesNotMatch(connectionContent, /setF5Voice\?\.\(requestData\)/)
})

test('desktop bridge preserves the audio MIME type when it uploads a local F5 sample', async () => {
  const main = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')

  assert.match(main, /const uploadMimeType =/)
  assert.match(main, /new Blob\(\[Buffer\.from\(audio\)\], \{ type: uploadMimeType \}\)/)
  assert.match(main, /audio\/ogg/)
})

test('chat voice settings do not duplicate and keep Piper as the safe fallback', async () => {
  const contentPreload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.match(contentPreload, /host\.querySelector\('\[data-roma-chat-voice-settings\]'\)/)
  assert.match(contentPreload, /falling back to Piper/)
  assert.match(contentPreload, /Активен Piper/)
})

test('only the local chat can manage saved voice samples', async () => {
  const connectionContent = await readFile(
    new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url),
    'utf8'
  )

  assert.match(connectionContent, /isLocalVoiceRequest/)
  assert.match(connectionContent, /connId !== 'local'/)
  assert.match(connectionContent, /Недоступно для удалённого подключения/)
})
