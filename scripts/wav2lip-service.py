"""Loopback-only local Wav2Lip service for RomaAI Video."""

from __future__ import annotations

import asyncio
import io
import logging
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import imageio_ffmpeg
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image, ImageOps, UnidentifiedImageError
import uvicorn


HOST = os.environ.get("ROMAWEBUI_SERVICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("ROMAWEBUI_SERVICE_PORT", "8094"))
MAX_IMAGE_BYTES = 15 * 1024 * 1024
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARS = 300
MAX_FRAME_EDGE = 1280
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
logger = logging.getLogger("uvicorn.error")


def ready() -> bool:
    return (SOURCE_DIR / "inference.py").exists() and CHECKPOINT.exists()


def ffmpeg_directory(work_dir: Path) -> Path:
    """Give upstream Wav2Lip the exact `ffmpeg.exe` name it invokes on Windows."""
    if os.name != "nt":
        return Path(shutil.which("ffmpeg") or "/usr/bin/ffmpeg").parent
    alias = FFMPEG_DIR / "ffmpeg.exe"
    if alias.is_file():
        return FFMPEG_DIR
    bin_dir = work_dir / "bin"
    bin_dir.mkdir(exist_ok=True)
    alias = bin_dir / "ffmpeg.exe"
    if not alias.is_file():
        shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), alias)
    return bin_dir


def prepare_portrait(payload: bytes, target: Path) -> None:
    try:
        with Image.open(io.BytesIO(payload)) as source:
            portrait = ImageOps.exif_transpose(source).convert("RGB")
            portrait.thumbnail((MAX_FRAME_EDGE, MAX_FRAME_EDGE), Image.Resampling.LANCZOS)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Не удалось прочитать портрет. Выберите JPEG, PNG или WebP.") from error
    portrait.save(target, "JPEG", quality=95)


def run_inference(
    image: Path, audio: Path, output: Path, cpu: bool = False, timeout: float = INFERENCE_TIMEOUT_SECONDS
) -> str:
    work_dir = output.parent
    (work_dir / "temp").mkdir(exist_ok=True)
    numba_cache = work_dir.parent / "roma-wav2lip-numba"
    numba_cache.mkdir(exist_ok=True)
    environment = dict(os.environ)
    # Librosa's JIT cache otherwise probes the installed Python package.
    environment["NUMBA_CACHE_DIR"] = str(numba_cache)
    environment["PATH"] = str(ffmpeg_directory(work_dir)) + os.pathsep + environment.get("PATH", "")
    if cpu:
        environment["CUDA_VISIBLE_DEVICES"] = "-1"
    command = [
        sys.executable,
        str(SOURCE_DIR / "inference.py"),
        "--checkpoint_path",
        str(CHECKPOINT),
        "--face",
        image.name,
        "--audio",
        audio.name,
        "--outfile",
        output.name,
        "--fps",
        "25",
        "--nosmooth",
        "--wav2lip_batch_size",
        "8",
    ]
    with subprocess.Popen(
        command,
        cwd=work_dir,
        env=environment,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    ) as process:
        try:
            stdout, stderr = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name == "nt":
                # The Windows venv launcher can leave inference and FFmpeg
                # alive after its own PID is killed.
                subprocess.run(
                    ["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                )
            if process.poll() is None:
                process.kill()
            raise
        if process.returncode:
            raise subprocess.CalledProcessError(process.returncode, command, stderr=stderr)
    return "cuda" if b"using cuda for inference" in stdout.lower() else "cpu"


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

    try:
        with tempfile.TemporaryDirectory(prefix="roma-video-") as temporary:
            directory = Path(temporary)
            source = directory / "portrait.jpg"
            speech = directory / "speech.wav"
            output = directory / "result.mp4"
            await asyncio.to_thread(prepare_portrait, image_bytes, source)
            speech.write_bytes(audio_bytes)
            started = time.monotonic()
            try:
                device = await asyncio.to_thread(run_inference, source, speech, output)
                device_warning = None
            except subprocess.CalledProcessError as error:
                diagnostic = (error.stderr or b"").lower()
                if not any(word in diagnostic for word in (b"cuda", b"cudnn", b"cublas", b"out of memory")):
                    raise
                remaining = INFERENCE_TIMEOUT_SECONDS - (time.monotonic() - started)
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(error.cmd, INFERENCE_TIMEOUT_SECONDS) from error
                device = "cpu"
                device_warning = "CUDA недоступна для Video: использую CPU, создание видео займёт больше времени."
                await asyncio.to_thread(run_inference, source, speech, output, True, remaining)
            if not output.exists() or output.stat().st_size < 1_000:
                raise HTTPException(status_code=503, detail="Wav2Lip не смог сохранить видео.")
            return Response(content=output.read_bytes(), media_type="video/mp4", headers={"X-Roma-Video-Device": device})
    except HTTPException:
        raise
    except subprocess.TimeoutExpired as error:
        raise HTTPException(status_code=504, detail="Генерация заняла слишком много времени. Попробуйте более короткую фразу.") from error
    except subprocess.CalledProcessError as error:
        if b"face not detected" in (error.stderr or b"").lower():
            raise HTTPException(status_code=422, detail="Лицо не найдено. Выберите портрет анфас с открытым лицом.") from error
        logger.error("Wav2Lip failed with exit code %s", error.returncode)
        raise HTTPException(status_code=503, detail="Wav2Lip не смог обработать портрет.") from error
    except PermissionError as error:
        logger.error("Wav2Lip could not write to its working directory")
        raise HTTPException(status_code=503, detail="Video не удалось записать временные файлы.") from error
    except Exception as error:
        logger.error("Wav2Lip generation failed (%s)", type(error).__name__)
        raise HTTPException(status_code=503, detail="Не удалось создать липсинг. Повторите попытку.") from error


if __name__ == "__main__":
    if HOST != "127.0.0.1":
        raise SystemExit("RomaAI Video may bind only to 127.0.0.1")
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
