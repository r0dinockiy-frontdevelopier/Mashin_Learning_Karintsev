"""Install the isolated local Wav2Lip runtime used by RomaAI Video."""

from __future__ import annotations

import os
import hashlib
import shutil
import subprocess
import sys
import urllib.request
import venv
from pathlib import Path


APP_DIR = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui"
VENV_DIR = APP_DIR / "wav2lip-python"
SOURCE_DIR = APP_DIR / "wav2lip-src"
MODEL_DIR = APP_DIR / "wav2lip-models"
CHECKPOINT = MODEL_DIR / "wav2lip.pth"
FACE_CHECKPOINT = SOURCE_DIR / "face_detection" / "detection" / "sfd" / "s3fd.pth"
WAV2LIP_REPOSITORY = "https://github.com/Rudrabha/Wav2Lip.git"
WAV2LIP_URL = "https://huggingface.co/gmk123/wav2lip/resolve/main/wav2lip.pth"
WAV2LIP_SHA256 = "b78b681b68ad9fe6c6fb1debc6ff43ad05834a8af8a62ffc4167b7b34ef63c37"
S3FD_URL = "https://www.adrianbulat.com/downloads/python-fan/s3fd-619a316812.pth"


def venv_python() -> Path:
    return VENV_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def run(python: Path, *args: str) -> None:
    subprocess.run([str(python), *args], check=True)


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def download(url: str, destination: Path, expected_sha256: str | None = None) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and destination.stat().st_size > 1_000_000 and (
        expected_sha256 is None or file_sha256(destination) == expected_sha256
    ):
        return
    if destination.exists():
        destination.unlink()
    temporary = destination.with_suffix(destination.suffix + ".part")
    urllib.request.urlretrieve(url, temporary)
    if expected_sha256 is not None and file_sha256(temporary) != expected_sha256:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"Checksum mismatch while downloading {destination.name}")
    temporary.replace(destination)


def patch_wav2lip_for_modern_librosa() -> None:
    """Keep upstream Wav2Lip compatible with modern librosa and PyTorch."""
    audio_source = SOURCE_DIR / "audio.py"
    source = audio_source.read_text(encoding="utf-8")
    old_call = "librosa.filters.mel(hp.sample_rate, hp.n_fft, n_mels=hp.num_mels,"
    new_call = "librosa.filters.mel(sr=hp.sample_rate, n_fft=hp.n_fft, n_mels=hp.num_mels,"
    if old_call in source:
        audio_source.write_text(source.replace(old_call, new_call), encoding="utf-8")

    inference_source = SOURCE_DIR / "inference.py"
    source = inference_source.read_text(encoding="utf-8")
    old_load = "torch.load(checkpoint_path)"
    new_load = "torch.load(checkpoint_path, weights_only=False)"
    if old_load in source:
        inference_source.write_text(source.replace(old_load, new_load), encoding="utf-8")


def main() -> int:
    if not venv_python().exists():
        print("[video] Creating isolated wav2lip-python environment…")
        venv.EnvBuilder(with_pip=True).create(VENV_DIR)

    python = venv_python()
    run(python, "-m", "pip", "install", "--upgrade", "pip")
    run(
        python,
        "-m",
        "pip",
        "install",
        "--upgrade",
        "torch",
        "torchvision",
        "--index-url",
        "https://download.pytorch.org/whl/cu126",
    )
    run(
        python,
        "-m",
        "pip",
        "install",
        "--upgrade",
        "numpy<2",
        "scipy",
        "librosa>=0.10.2",
        "opencv-python-headless",
        "tqdm",
        "ffmpeg-python",
        "imageio-ffmpeg",
        "fastapi",
        "uvicorn",
        "python-multipart",
    )

    if not (SOURCE_DIR / "inference.py").exists():
        if SOURCE_DIR.exists():
            shutil.rmtree(SOURCE_DIR)
        subprocess.run(["git", "clone", "--depth", "1", WAV2LIP_REPOSITORY, str(SOURCE_DIR)], check=True)

    patch_wav2lip_for_modern_librosa()
    download(WAV2LIP_URL, CHECKPOINT, WAV2LIP_SHA256)
    download(S3FD_URL, FACE_CHECKPOINT)
    print(f"[video] Ready: {python}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
