import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('Wav2Lip runs as a loopback-only lazy local service with a CPU fallback', async () => {
  const [bootstrap, service, main, preload] = await Promise.all([
    read('../scripts/wav2lip-bootstrap.py'),
    read('../scripts/wav2lip-service.py'),
    read('../src/main/index.ts'),
    read('../src/preload/index.ts')
  ])

  assert.match(bootstrap, /wav2lip-python/)
  assert.match(bootstrap, /Rudrabha\/Wav2Lip/)
  assert.match(bootstrap, /wav2lip\.pth/)
  assert.match(bootstrap, /gmk123\/wav2lip\/resolve\/main\/wav2lip\.pth/)
  assert.match(bootstrap, /b78b681b68ad9fe6c6fb1debc6ff43ad05834a8af8a62ffc4167b7b34ef63c37/)
  assert.match(bootstrap, /imageio-ffmpeg/)
  assert.match(bootstrap, /patch_wav2lip_for_modern_librosa/)
  assert.match(bootstrap, /librosa\.filters\.mel\(sr=hp\.sample_rate, n_fft=hp\.n_fft/)
  assert.match(bootstrap, /torch\.load\(checkpoint_path, weights_only=False\)/)
  assert.match(service, /HOST != "127\.0\.0\.1"/)
  assert.match(service, /MAX_TEXT_CHARS = 300/)
  assert.match(service, /--face/)
  assert.match(service, /--audio/)
  assert.match(service, /CUDA_VISIBLE_DEVICES/)
  assert.match(service, /imageio_ffmpeg\.get_ffmpeg_exe/)
  assert.match(service, /wav2lip-bin/)
  assert.match(service, /ffmpeg\.exe/)
  assert.match(main, /VIDEO_PORT = 8094/)
  assert.match(main, /video:generate/)
  assert.match(preload, /generateLipSyncVideo/)
})

test('Wav2Lip service rejects unsafe or unsupported input before inference', async () => {
  const service = await read('../scripts/wav2lip-service.py')

  assert.match(service, /len\(text\.strip\(\)\) > MAX_TEXT_CHARS/)
  assert.match(service, /not image\.content_type\.startswith\("image\/"\)/)
  assert.match(service, /MAX_IMAGE_BYTES/)
  assert.match(service, /TemporaryDirectory/)
})
