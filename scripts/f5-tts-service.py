"""Loopback-only F5-TTS voice-cloning service for RomaWebUI.

Reference voices are stored locally. The service never receives audio or text
from a remote endpoint and refuses synthesis unless the caller names a saved
reference sample.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import importlib.util
import logging
import sys
import tempfile
import time
import uuid
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel


HOST = os.environ.get('ROMAWEBUI_SERVICE_HOST', '127.0.0.1')
PORT = int(os.environ.get("ROMAWEBUI_SERVICE_PORT", "8093"))
MAX_AUDIO_BYTES = 25 * 1024 * 1024
MAX_TEXT_CHARS = 1_500
SPEAK_TIMEOUT_SECONDS = 180
VOICE_DIR = Path(os.environ.get("ROMAWEBUI_F5_VOICE_DIR") or (
    Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui" / "f5-voices"
))
VOICE_INDEX = VOICE_DIR / "voices.json"
SETTINGS_FILE = VOICE_DIR / "settings.json"
app = FastAPI(title="RomaWebUI F5-TTS", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

engine: Any | None = None
device = "cuda" if torch.cuda.is_available() else "cpu"
device_warning: str | None = None
engine_lock = asyncio.Lock()
logger = logging.getLogger("uvicorn.error")


class SpeakRequest(BaseModel):
    text: str
    voiceId: str


class SettingsRequest(BaseModel):
    voiceId: str | None = None


def load_voices() -> list[dict[str, Any]]:
    if not VOICE_INDEX.exists():
        return []
    try:
        data = json.loads(VOICE_INDEX.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError):
        return []


def save_voices(voices: list[dict[str, Any]]) -> None:
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    temporary = VOICE_INDEX.with_suffix(".tmp")
    temporary.write_text(json.dumps(voices, ensure_ascii=False), encoding="utf-8")
    temporary.replace(VOICE_INDEX)


def load_settings() -> dict[str, Any]:
    if not SETTINGS_FILE.exists():
        return {"voiceId": None}
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        return {"voiceId": data.get("voiceId") if isinstance(data, dict) else None}
    except (OSError, json.JSONDecodeError):
        return {"voiceId": None}


def save_settings(voice_id: str | None) -> None:
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    temporary = SETTINGS_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps({"voiceId": voice_id}), encoding="utf-8")
    temporary.replace(SETTINGS_FILE)


def sample_duration(path: Path) -> float:
    try:
        return round(float(sf.info(str(path)).duration), 2)
    except RuntimeError:
        return 0.0


def permitted_audio(payload: bytes) -> bool:
    return payload.startswith((b"RIFF", b"ID3", b"fLaC", b"OggS"))


def extension_for(upload: UploadFile) -> str:
    name = Path(upload.filename or "reference.wav").suffix.lower()
    return name if name in {".wav", ".mp3", ".flac", ".ogg"} else ".wav"


def lookup_voice(voice_id: str) -> dict[str, Any]:
    for voice in load_voices():
        if voice.get("id") == voice_id:
            return voice
    raise HTTPException(status_code=404, detail="Выбранный образец голоса не найден.")


def load_reference_audio(source: str) -> tuple[torch.Tensor, int]:
    samples, sample_rate = sf.read(source, dtype="float32", always_2d=True)
    return torch.from_numpy(samples.T.copy()), sample_rate


def get_engine() -> Any:
    global engine
    if engine is None:
        from f5_tts.api import F5TTS

        if os.name == "nt":
            from f5_tts.infer import utils_infer

            # F5 passes a preprocessed PCM WAV here. Decode it without
            # TorchCodec's separate Windows FFmpeg DLL dependency.
            utils_infer.torchaudio = SimpleNamespace(
                load=load_reference_audio,
                transforms=utils_infer.torchaudio.transforms,
            )
        engine = F5TTS(device=device)
    return engine


def move_engine_to_cpu() -> None:
    global engine, device, device_warning
    device = 'cpu'
    device_warning = "CUDA недоступна для F5-TTS, использую CPU."
    engine = None
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def synthesize(voice: dict[str, Any], text: str) -> bytes:
    reference = VOICE_DIR / voice["file"]
    if not reference.exists():
        raise HTTPException(status_code=404, detail="Файл образца голоса не найден.")

    with tempfile.TemporaryDirectory(prefix="roma-f5-") as output_dir:
        output = Path(output_dir) / "speech.wav"
        input_wav = Path(output_dir) / "reference.wav"
        samples, sample_rate = sf.read(reference, dtype="float32")
        sf.write(input_wav, samples, sample_rate, subtype="PCM_16")
        get_engine().infer(
            ref_file=str(input_wav),
            ref_text=voice.get("transcript", ""),
            gen_text=text,
            file_wave=str(output),
            nfe_step=16,
        )
        if not output.exists():
            raise RuntimeError("F5-TTS не создал аудиофайл.")
        return output.read_bytes()


async def synthesize_with_fallback(voice: dict[str, Any], text: str) -> bytes:
    global device
    try:
        return await asyncio.wait_for(asyncio.to_thread(synthesize, voice, text), timeout=SPEAK_TIMEOUT_SECONDS)
    except (RuntimeError, torch.cuda.OutOfMemoryError) as error:
        if device != "cuda":
            raise error
        move_engine_to_cpu()
        return await asyncio.wait_for(asyncio.to_thread(synthesize, voice, text), timeout=SPEAK_TIMEOUT_SECONDS)


@app.get('/health')
def health() -> dict[str, Any]:
    return {
        "serviceReady": True,
        "ready": engine is not None,
        "installed": True,
        "f5Installed": importlib.util.find_spec("f5_tts") is not None,
        "python": sys.executable,
        "device": device,
        "warning": device_warning,
    }


@app.post('/prepare')
async def prepare() -> dict[str, Any]:
    async with engine_lock:
        try:
            try:
                await asyncio.to_thread(get_engine)
            except torch.cuda.OutOfMemoryError:
                if device != "cuda":
                    raise
                move_engine_to_cpu()
                await asyncio.to_thread(get_engine)
        except Exception as error:
            logger.exception("F5-TTS model preparation failed")
            raise HTTPException(
                status_code=503,
                detail="Не удалось загрузить модель F5-TTS и вокодер. Проверьте доступ к Hugging Face и повторите.",
            ) from error
    return health()


@app.get('/voices')
def voices() -> list[dict[str, Any]]:
    return [
        {key: voice[key] for key in ("id", "name", "durationSeconds") if key in voice}
        for voice in load_voices()
    ]


@app.get('/settings')
def settings() -> dict[str, Any]:
    return load_settings()


@app.post('/settings')
def update_settings(request: SettingsRequest) -> dict[str, Any]:
    if request.voiceId:
        lookup_voice(request.voiceId)
    save_settings(request.voiceId)
    return {"voiceId": request.voiceId}


@app.post('/voices')
async def add_voice(audio: UploadFile = File(...), transcript: str = Form("")) -> JSONResponse:
    if not audio.content_type or not audio.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Нужен аудиофайл WAV, MP3, FLAC или OGG.")
    payload = await audio.read()
    if not payload or len(payload) > MAX_AUDIO_BYTES or not permitted_audio(payload):
        raise HTTPException(status_code=400, detail="Образец пустой, слишком большой или имеет неподдерживаемый формат.")

    voice_id = uuid.uuid4().hex
    filename = f"{voice_id}{extension_for(audio)}"
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    destination = VOICE_DIR / filename
    destination.write_bytes(payload)
    duration = sample_duration(destination)
    if duration <= 0 or duration > 45:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Нужен образец голоса длительностью от 1 до 45 секунд.")

    voice = {
        "id": voice_id,
        "name": Path(audio.filename or "Мой голос").stem[:80] or "Мой голос",
        "file": filename,
        "durationSeconds": duration,
        "transcript": transcript[:500],
        "createdAt": int(time.time()),
    }
    stored = load_voices()
    stored.append(voice)
    save_voices(stored)
    return JSONResponse({key: voice[key] for key in ("id", "name", "durationSeconds")})


@app.delete('/voices/{voice_id}')
def delete_voice(voice_id: str) -> dict[str, bool]:
    voice = lookup_voice(voice_id)
    (VOICE_DIR / voice["file"]).unlink(missing_ok=True)
    save_voices([item for item in load_voices() if item.get("id") != voice_id])
    if load_settings().get("voiceId") == voice_id:
        save_settings(None)
    return {"deleted": True}


@app.post('/speak')
async def speak(request: SpeakRequest) -> Response:
    text = request.text.strip()
    if not text or len(text) > MAX_TEXT_CHARS:
        raise HTTPException(status_code=400, detail="Текст должен содержать от 1 до 1500 символов.")
    voice = lookup_voice(request.voiceId)
    try:
        async with engine_lock:
            audio = await synthesize_with_fallback(voice, text)
    except TimeoutError as error:
        raise HTTPException(status_code=504, detail="F5-TTS не успел подготовить ответ.") from error
    except HTTPException:
        raise
    except Exception as error:
        logger.error("F5-TTS synthesis failed (%s)", type(error).__name__)
        raise HTTPException(status_code=503, detail="Не удалось подготовить локальный голосовой ответ.") from error
    return Response(content=audio, media_type="audio/wav")


if __name__ == "__main__":
    if HOST != "127.0.0.1":
        raise SystemExit("RomaWebUI F5-TTS may bind only to 127.0.0.1")
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
