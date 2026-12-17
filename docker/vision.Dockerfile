FROM python:3.11-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    APPDATA=/data \
    ROMAWEBUI_SERVICE_HOST=0.0.0.0 \
    ROMAWEBUI_SERVICE_PORT=8092 \
    ROMAWEBUI_ALLOW_NON_LOOPBACK=1 \
    YOLO_CONFIG_DIR=/data/yolo-config

RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision \
    && pip install --no-cache-dir ultralytics fastapi uvicorn python-multipart pillow

WORKDIR /app
COPY scripts/yolo-service.py /app/yolo-service.py

VOLUME ["/data"]
EXPOSE 8092
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8092/health', timeout=5)"
CMD ["python", "/app/yolo-service.py"]
