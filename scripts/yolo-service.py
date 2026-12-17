"""Loopback-only YOLO object detection service for RomaWebUI."""

from __future__ import annotations

import base64
import io
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from PIL import Image
import torch
from ultralytics import YOLO
import uvicorn


HOST = os.environ.get('ROMAWEBUI_SERVICE_HOST', '127.0.0.1')
PORT = int(os.environ.get("ROMAWEBUI_SERVICE_PORT", "8092"))
ALLOW_NON_LOOPBACK = os.environ.get('ROMAWEBUI_ALLOW_NON_LOOPBACK') == '1'
MODEL_NAME = "yolo11n.pt"
MODEL_DIR = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "open-webui" / "yolo-models"
MODEL_PATH = MODEL_DIR / MODEL_NAME
app = FastAPI(title="RomaWebUI Vision", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    # The API listens only on 127.0.0.1. The native Vision window can therefore
    # safely access it from both Vite (development) and the packaged file page.
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
model: YOLO | None = None
device = "cuda" if torch.cuda.is_available() else "cpu"
device_warning: str | None = None


def get_model() -> YOLO:
    global model
    if model is None:
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        model = YOLO(str(MODEL_PATH))
    return model


def encode_png(image: Image.Image) -> str:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def run_detection(image: Image.Image) -> tuple[list[dict[str, Any]], Image.Image, str | None]:
    global device, device_warning
    try:
        results = get_model()(image, device=device, verbose=False)
    except RuntimeError as error:
        if device != "cuda":
            raise
        device = 'cpu'
        device_warning = "CUDA inference failed; switched to CPU."
        results = get_model()(image, device=device, verbose=False)

    result = results[0]
    names = result.names
    detections: list[dict[str, Any]] = []
    for box in result.boxes:
        left, top, right, bottom = [round(float(value), 2) for value in box.xyxy[0].tolist()]
        class_id = int(box.cls[0].item())
        detections.append(
            {
                "label": str(names[class_id]),
                "confidence": round(float(box.conf[0].item()), 4),
                "box": [left, top, right, bottom],
            }
        )
    annotated_bgr = result.plot()
    annotated = Image.fromarray(annotated_bgr[:, :, ::-1])
    return detections, annotated, device_warning


@app.get('/health')
def health() -> dict[str, Any]:
    return {"ready": True, "device": device, "model": MODEL_NAME, "warning": device_warning}


@app.post('/detect')
async def detect(image: UploadFile = File(...)) -> JSONResponse:
    # Some local clients (including PowerShell and older WebView uploads) use
    # application/octet-stream for a real image. Pillow below still verifies
    # the bytes, so accepting that neutral type does not accept malformed data.
    if image.content_type and not (
        image.content_type.startswith("image/") or image.content_type == "application/octet-stream"
    ):
        raise HTTPException(status_code=400, detail="Нужно загрузить изображение.")
    payload = await image.read()
    if not payload or len(payload) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Файл пустой или слишком большой.")
    try:
        source = Image.open(io.BytesIO(payload)).convert("RGB")
    except Exception as error:
        raise HTTPException(status_code=400, detail="Не удалось прочитать изображение.") from error

    try:
        detections, annotated, warning = run_detection(source)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail="YOLO не смог обработать изображение.") from error

    return JSONResponse(
        {
            "device": device,
            "detections": detections,
            "imageBase64": encode_png(annotated),
            "warning": warning,
        }
    )


if __name__ == "__main__":
    if HOST != "127.0.0.1" and not ALLOW_NON_LOOPBACK:
        raise SystemExit("RomaWebUI Vision may bind only to 127.0.0.1")
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
