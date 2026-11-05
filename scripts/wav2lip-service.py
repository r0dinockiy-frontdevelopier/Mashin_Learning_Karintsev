"""Loopback-only local Wav2Lip service for RomaAI Video."""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import imageio_ffmpeg
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
import uvicorn


HOST = os.environ.get("ROMAWEBUI_SERVICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("ROMAWEBUI_SERVICE_PORT", "8094"))
MAX_IMAGE_BYTES = 15 * 1024 * 1024
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARS = 300
INFERENCE_TIMEOUT_SECONDS = 240
APP_DIR = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui"
SOURCE_DIR = APP_DIR / "wav2lip-src"
CHECKPOINT = APP_DIR / "wav2lip-models" / "wav2lip.pth"
FFMPEG_DIR = APP_DIR / "wav2lip-bin"
app = FastAPI(title="RomaAI Video", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
device = "cuda"
device_warning: str | None = None


def ready() -> bool:
    return (SOURCE_DIR / "inference.py").exists() and CHECKPOINT.exists()


def ffmpeg_directory() -> Path:
    """Give upstream Wav2Lip the exact `ffmpeg.exe` name it invokes on Windows."""
    alias = FFMPEG_DIR / "ffmpeg.exe"
    if not alias.exists():
        FFMPEG_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), alias)
    return FFMPEG_DIR


def run_inference(image: Path, audio: Path, output: Path, cpu: bool = False) -> None:
    environment = dict(os.environ)
    environment["PATH"] = str(ffmpeg_directory()) + os.pathsep + environment.get("PATH", "")
    if cpu:
        environment["CUDA_VISIBLE_DEVICES"] = "-1"
    command = [
        sys.executable,
        "inference.py",
        "--checkpoint_path",
        str(CHECKPOINT),
        "--face",
        str(image),
        "--audio",
        str(audio),
        "--outfile",
        str(output),
        "--fps",
        "25",
        "--nosmooth",
    ]
    subprocess.run(
        command,
        cwd=SOURCE_DIR,
        env=environment,
        check=True,
        timeout=INFERENCE_TIMEOUT_SECONDS,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ready": ready(), "device": device, "warning": device_warning}


@app.post("/generate")
async def generate(
    image: UploadFile = File(...),
    audio: UploadFile = File(...),
    text: str = Form(""),
) -> Response:
    global device, device_warning
    if not ready():
        raise HTTPException(status_code=503, detail="Wav2Lip ещё не установлен.")
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Нужно загрузить портрет в формате изображения.")
    if not audio.content_type or not audio.content_type.startswith("audio/"):
        raise HTTPException(status_code=400, detail="Нужно передать локальное аудио WAV.")
    if len(text.strip()) > MAX_TEXT_CHARS:
        raise HTTPException(status_code=400, detail="Текст не должен превышать 300 символов.")

    image_bytes = await image.read()
    audio_bytes = await audio.read()
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Изображение пустое или слишком большое.")
    if not audio_bytes or len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=400, detail="Аудио пустое или слишком большое.")

    temporary = tempfile.TemporaryDirectory(prefix="roma-video-")
    directory = Path(temporary.name)
    source = directory / "portrait.jpg"
    speech = directory / "speech.wav"
    output = directory / "result.mp4"
    source.write_bytes(image_bytes)
    speech.write_bytes(audio_bytes)

    try:
        try:
            await asyncio.to_thread(run_inference, source, speech, output, False)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
            if device != "cuda":
                raise error
            device = "cpu"
            device_warning = "CUDA недоступна для Video: использую CPU, создание видео займёт больше времени."
            await asyncio.to_thread(run_inference, source, speech, output, True)
        if not output.exists() or output.stat().st_size < 1_000:
            raise HTTPException(status_code=503, detail="Wav2Lip не создал видео. Используйте портрет с одним лицом анфас.")
        return Response(content=output.read_bytes(), media_type="video/mp4")
    except Exception as error:
        raise HTTPException(status_code=503, detail="Не удалось создать lip-sync видео. Проверьте фото лица и повторите попытку.") from error
    finally:
        temporary.cleanup()


if __name__ == "__main__":
    if HOST != "127.0.0.1":
        raise SystemExit("RomaAI Video may bind only to 127.0.0.1")
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
