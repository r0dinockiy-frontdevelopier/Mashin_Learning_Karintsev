"""Generate a local WAV reply with the installed Russian Piper voice."""

from __future__ import annotations

import argparse
import base64
import io
import json
import sys
import wave
from pathlib import Path

from piper import PiperVoice


VOICE_NAME = "ru_RU-ruslan-medium.onnx"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voices-dir", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--text-base64", required=True)
    args = parser.parse_args()

    text = base64.b64decode(args.text_base64).decode("utf-8").strip()
    if not text:
        raise ValueError("Text is empty")

    model_path = Path(args.voices_dir) / VOICE_NAME
    if not model_path.is_file() or not Path(f"{model_path}.json").is_file():
        raise FileNotFoundError("Russian Piper voice is not installed")

    voice = PiperVoice.load(model_path)
    if args.output == "-":
        audio = io.BytesIO()
        with wave.open(audio, "wb") as wav_file:
            voice.synthesize_wav(text, wav_file)
        sys.stdout.buffer.write(audio.getvalue())
        return 0

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(output_path), "wb") as wav_file:
        voice.synthesize_wav(text, wav_file)

    print(json.dumps({"audioPath": str(output_path)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False), file=sys.stderr)
        raise SystemExit(1)
