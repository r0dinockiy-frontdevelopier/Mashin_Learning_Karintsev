import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('F5 service is loopback-only and requires an explicit saved voice', async () => {
  const source = await readFile(new URL('../scripts/f5-tts-service.py', import.meta.url), 'utf8')

  assert.match(source, /HOST\s*=\s*os\.environ\.get\('ROMAWEBUI_SERVICE_HOST', '127\.0\.0\.1'\)/)
  assert.match(source, /@app\.post\('\/voices'\)/)
  assert.match(source, /transcript: str = Form\(""/)
  assert.match(source, /@app\.get\('\/voices'\)/)
  assert.match(source, /@app\.delete\('\/voices\/\{voice_id\}'\)/)
  assert.match(source, /@app\.post\('\/speak'\)/)
  assert.match(source, /@app\.get\('\/settings'\)/)
  assert.match(source, /@app\.post\('\/settings'\)/)
  assert.match(source, /voiceId/)
  assert.match(source, /HTTPException\(status_code=404/)
})

test('F5 service has local sample limits, CUDA fallback, and cleanup', async () => {
  const source = await readFile(new URL('../scripts/f5-tts-service.py', import.meta.url), 'utf8')

  assert.match(source, /MAX_AUDIO_BYTES/)
  assert.match(source, /TemporaryDirectory/)
  assert.match(source, /torch\.cuda\.is_available\(\)/)
  assert.match(source, /device = 'cpu'/)
  assert.match(source, /asyncio\.wait_for/)
  assert.match(source, /SETTINGS_FILE/)
})

test('F5 reads its preprocessed WAV through SoundFile on Windows', async () => {
  const source = await readFile(new URL('../scripts/f5-tts-service.py', import.meta.url), 'utf8')
  assert.match(source, /sf\.read\(source, dtype="float32", always_2d=True\)/)
  assert.match(source, /load=load_reference_audio/)
})

test('F5 bootstrap uses its own lazy environment', async () => {
  const source = await readFile(new URL('../scripts/f5-tts-bootstrap.py', import.meta.url), 'utf8')

  assert.match(source, /f5-python/)
  assert.match(source, /f5-tts/)
  assert.match(source, /torch/)
  assert.match(source, /venv/)
})
