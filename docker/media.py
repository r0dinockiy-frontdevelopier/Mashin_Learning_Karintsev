"""CPU inference for the browser. Only the internal Compose network reaches this API."""
import asyncio
import io
import subprocess
import wave
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile
from faster_whisper import WhisperModel
from piper import PiperVoice
from pydantic import BaseModel

import wav2lip_bootstrap as weights
import wav2lip_service as video
import yolo_service as photo


def fetch(url, name, digest):
    target = Path('/data') / name
    if target.is_file() and weights.file_sha256(target).startswith(digest):
        return
    print('Downloading', name, flush=True)
    part = target.with_suffix('.part')
    subprocess.run(['curl', '-fsSL', '--retry', '4', '--max-time', '900', url, '-o', part], check=True)
    if not weights.file_sha256(part).startswith(digest):
        raise RuntimeError(f'Checksum mismatch: {name}')
    part.replace(target)


@asynccontextmanager
async def startup(app):
    fetch(weights.WAV2LIP_URL, 'wav2lip.pth', weights.WAV2LIP_SHA256)
    fetch(weights.S3FD_URL, 's3fd.pth', '619a316812')
    if not video.ready() or not weights.FACE_CHECKPOINT.is_file():
        raise RuntimeError('Missing video models')
    photo.device = 'cpu'
    photo.get_model()
    app.state.voice = PiperVoice.load('/opt/ru_RU-ruslan-medium.onnx')
    app.state.whisper = WhisperModel('/opt/whisper', device='cpu', compute_type='int8', cpu_threads=2)
    yield


app = FastAPI(lifespan=startup, docs_url=None, redoc_url=None)
app.post('/detect')(photo.detect)
video_slot = asyncio.Lock()


@app.get('/health')
def health():
    return {'ready': True, 'models': ['YOLO11n', 'Whisper base', 'Piper ruslan', 'Wav2Lip']}


class Speech(BaseModel):
    text: str


@app.post('/speak')
def speak(request: Speech):
    text = request.text.strip()
    if not 0 < len(text) <= 2000:
        raise HTTPException(400, 'Для озвучки нужен текст до 2000 символов.')
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as output:
        app.state.voice.synthesize_wav(text, output)
    return Response(buffer.getvalue(), media_type='audio/wav')


def normalize(payload, limit, pad=False):
    # Decode the actual container (including MediaRecorder WebM/Opus) from stdin.
    try:
        pcm = subprocess.run([
            'ffmpeg', '-v', 'error', '-protocol_whitelist', 'pipe', '-i', 'pipe:0',
            '-vn', '-t', str(limit + 1), '-ar', '16000', '-ac', '1', '-f', 's16le', 'pipe:1'
        ], input=payload, stdout=subprocess.PIPE, timeout=20, check=True).stdout
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        raise HTTPException(400, 'Не удалось прочитать запись. Запишите голос ещё раз.') from error
    if len(pcm) < 6400 or len(pcm) > limit * 32000:
        raise HTTPException(400, f'Нужна запись от 0,2 до {limit} секунд.')
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as output:
        output.setparams((1, 2, 16000, 0, 'NONE', ''))
        output.writeframes(pcm)
        if pad:
            output.writeframes(bytes(8000))
    buffer.seek(0)
    return buffer


@app.post('/transcribe')
def transcribe(file: UploadFile = File(...)):
    audio = normalize(file.file.read(), 60)
    segments, _ = app.state.whisper.transcribe(
        audio, language='ru', beam_size=5, vad_filter=True,
        initial_prompt='Казань, Татарстан, КНИТУ, Удмуртия, Ижевск.',
    )
    text = ' '.join(s.text.strip() for s in segments).strip()
    if not text:
        raise HTTPException(422, 'Речь не слышна. Проверьте микрофон и повторите вопрос.')
    return {'text': text}


@app.post('/generate')
async def generate(image: UploadFile = File(...), audio: UploadFile = File(...), text: str = Form('')):
    async with video_slot:
        wav = await asyncio.to_thread(normalize, await audio.read(), 30, True)
        with wav:
            speech = UploadFile(wav, filename='speech.wav', headers={'content-type': 'audio/wav'})
            return await video.generate(image, speech, text)
