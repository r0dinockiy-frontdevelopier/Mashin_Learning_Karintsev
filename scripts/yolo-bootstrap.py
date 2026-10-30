"""Create the isolated Python environment used only by RomaWebUI Vision."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import venv
from pathlib import Path


APP_DIR = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui"
VENV_DIR = APP_DIR / "vision-python"


def venv_python() -> Path:
    return VENV_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def run(python: Path, *args: str) -> None:
    subprocess.run([str(python), *args], check=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cpu", action="store_true", help="Install CPU PyTorch instead of CUDA PyTorch")
    args = parser.parse_args()

    if not venv_python().exists():
        print("[vision] Creating isolated vision-python environment…")
        venv.EnvBuilder(with_pip=True).create(VENV_DIR)

    python = venv_python()
    run(python, "-m", "pip", "install", "--upgrade", "pip")
    if not args.cpu:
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
    run(python, "-m", "pip", "install", "--upgrade", "ultralytics", "fastapi", "uvicorn", "python-multipart")
    print(f"[vision] Ready: {python}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
