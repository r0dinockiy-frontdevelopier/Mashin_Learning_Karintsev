"""Install F5-TTS only when a RomaWebUI user explicitly requests it."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import venv
from pathlib import Path


APP_DIR = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui"
VENV_DIR = APP_DIR / "f5-python"


def venv_python() -> Path:
    return VENV_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def run(python: Path, *args: str) -> None:
    subprocess.run([str(python), "-m", "pip", *args], check=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cpu", action="store_true", help="install a CPU PyTorch build")
    args = parser.parse_args()

    if not venv_python().exists():
        venv.EnvBuilder(with_pip=True).create(VENV_DIR)

    python = venv_python()
    run(python, "install", "--upgrade", "pip")
    if args.cpu:
        run(python, "install", "--upgrade", "torch", "torchaudio")
    else:
        run(
            python,
            "install",
            "--upgrade",
            "torch",
            "torchaudio",
            "--index-url",
            "https://download.pytorch.org/whl/cu126",
        )
    run(python, "install", "--upgrade", "f5-tts", "fastapi", "uvicorn", "python-multipart", "soundfile")


if __name__ == "__main__":
    main()
