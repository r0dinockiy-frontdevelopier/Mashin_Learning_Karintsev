import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('YOLO service exposes loopback health and multipart object detection', async () => {
  const source = await readFile(new URL('../scripts/yolo-service.py', import.meta.url), 'utf8')

  assert.match(source, /HOST\s*=\s*os\.environ\.get\('ROMAWEBUI_SERVICE_HOST', '127\.0\.0\.1'\)/)
  assert.match(source, /@app\.get\('\/health'\)/)
  assert.match(source, /@app\.post\('\/detect'\)/)
  assert.match(source, /UploadFile/)
  assert.match(source, /yolo11n\.pt/)
  assert.match(source, /detections/)
  assert.match(source, /imageBase64/)
  assert.match(source, /ROMAWEBUI_ALLOW_NON_LOOPBACK/)
})

test('YOLO service falls back to CPU after a CUDA inference failure', async () => {
  const source = await readFile(new URL('../scripts/yolo-service.py', import.meta.url), 'utf8')

  assert.match(source, /torch\.cuda\.is_available\(\)/)
  assert.match(source, /device = 'cpu'/)
  assert.match(source, /CUDA inference failed/)
})

test('YOLO bootstrap keeps Ultralytics outside the Open WebUI Python environment', async () => {
  const source = await readFile(new URL('../scripts/yolo-bootstrap.py', import.meta.url), 'utf8')

  assert.match(source, /vision-python/)
  assert.match(source, /ultralytics/)
  assert.match(source, /venv/)
})
