import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('browser Voice records microphone audio and sends it to the local transcription proxy', async () => {
  const workspace = await read('../web/src/components/WebVoiceWorkspace.svelte')

  assert.match(workspace, /MediaRecorder/)
  assert.match(workspace, /getUserMedia\(\{ audio: true \}\)/)
  assert.match(workspace, /decodeAudioData/)
  assert.match(workspace, /audioBufferToWav/)
  assert.match(workspace, /\/api\/transcribe/)
  assert.doesNotMatch(workspace, /SpeechRecognition/)
})

test('browser Video can start from a photo and text without a microphone recording', async () => {
  const workspace = await read('../web/src/components/WebVideoWorkspace.svelte')

  assert.match(workspace, /if \(audio\)/)
  assert.match(workspace, /!image \|\| \(!audio && !text\.trim\(\)\)/)
  assert.doesNotMatch(workspace, /if \(!image \|\| !audio\) return/)
})

test('container proxy exposes transcription and keeps base64 available to every route', async () => {
  const server = await read('../scripts/pet_web_server.py')

  assert.match(server, /'\/api\/transcribe'/)
  assert.match(server, /VOICE_BASE_URL.*\/transcribe/)
  assert.match(server, /\/api\/speak/)
  assert.doesNotMatch(server, /host\.docker\.internal|Запустите desktop/)
  assert.match(await read('../web/src/components/WebVoiceWorkspace.svelte'), /\/api\/speak/)
  assert.match(server, /timeout=max\(PROXY_TIMEOUT, 300\)/)
  assert.doesNotMatch(server, /elif action == 'demo':\s*import base64/)
})
