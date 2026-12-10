import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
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
  assert.match(main, /VIDEO_PORT = Number\(process\.env\.ROMAWEBUI_VIDEO_PORT \|\| 8094\)/)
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

test('Wav2Lip bounds large portrait dimensions and confines scratch files to the request directory', (t) => {
  const python = process.env.APPDATA && join(process.env.APPDATA, 'open-webui', 'wav2lip-python', 'Scripts', 'python.exe')
  if (!python || !existsSync(python)) return t.skip('local Video environment is not installed')
  const program = `
import io, runpy, tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch
from PIL import Image

service = runpy.run_path("scripts/wav2lip-service.py")
image = io.BytesIO()
Image.new("RGB", (4000, 6000)).save(image, "JPEG")
with tempfile.TemporaryDirectory() as tmp:
    job = Path(tmp) / "job"
    job.mkdir()
    face = job / "portrait.jpg"
    service["prepare_portrait"](image.getvalue(), face)
    with Image.open(face) as prepared:
        assert prepared.size == (853, 1280), prepared.size
    def inference(args, *, cwd, env, **kwargs):
        assert cwd == job
        assert (job / "temp").is_dir()
        assert Path(env["NUMBA_CACHE_DIR"]) == job.parent / "roma-wav2lip-numba"
        assert Path(env["NUMBA_CACHE_DIR"]).is_dir()
        assert Path(args[1]).is_absolute()
        assert args[args.index("--face") + 1] == "portrait.jpg"
        assert args[args.index("--outfile") + 1] == "result.mp4"
        handle = MagicMock()
        handle.__enter__.return_value = handle
        handle.communicate.return_value = (b"Using cuda for inference.", b"")
        handle.returncode = 0
        return handle
    with patch.object(service["subprocess"], "Popen", side_effect=inference):
        assert service["run_inference"](face, job / "speech.wav", job / "result.mp4") == "cuda"
`
  const result = spawnSync(python, ['-B', '-c', program], {
    encoding: 'utf8',
    cwd: new URL('../', import.meta.url),
    timeout: 20_000,
    windowsHide: true
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr)
})
