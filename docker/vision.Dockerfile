FROM python:3.11-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 APPDATA=/opt/models \
    OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=2 \
    YOLO_CONFIG_DIR=/tmp/yolo-config
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl ffmpeg libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home romaai && mkdir /data && chown romaai /data
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.6.0 torchvision==0.21.0 \
    && pip install --no-cache-dir numpy==1.26.4 opencv-python==4.11.0.86 ultralytics==8.3.161 \
       fastapi uvicorn python-multipart pillow librosa==0.10.2.post1 imageio-ffmpeg \
       piper-tts==1.3.0 faster-whisper==1.2.1
COPY scripts/wav2lip-bootstrap.py ./wav2lip_bootstrap.py
RUN set -eu; base=/opt/models/open-webui; \
    mkdir -p "$base/yolo-models" "$base/wav2lip-src" /opt/whisper; \
    curl -fLsS --retry 5 https://codeload.github.com/Rudrabha/Wav2Lip/tar.gz/bac9a81e63ecc153202353372e5724b83d9e6322 -o /tmp/wav.tar.gz; \
    tar -xzf /tmp/wav.tar.gz --strip-components=1 -C "$base/wav2lip-src"; \
    rm /tmp/wav.tar.gz; \
    python -c "import wav2lip_bootstrap as w; w.patch_wav2lip_for_modern_librosa()"; \
    ln -s /data "$base/wav2lip-models"; \
    ln -s /data/s3fd.pth "$base/wav2lip-src/face_detection/detection/sfd/s3fd.pth"; \
    curl -fLsS --retry 5 https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt -o "$base/yolo-models/yolo11n.pt"; \
    for file in ru_RU-ruslan-medium.onnx ru_RU-ruslan-medium.onnx.json; do \
      curl -fLsS --retry 5 "https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/ruslan/medium/$file" -o "/opt/$file"; \
    done; \
    for file in model.bin config.json vocabulary.txt tokenizer.json; do \
      curl -fLsS --retry 5 "https://huggingface.co/Systran/faster-whisper-base/resolve/main/$file" -o "/opt/whisper/$file"; \
    done
COPY scripts/yolo-service.py ./yolo_service.py
COPY scripts/wav2lip-service.py ./wav2lip_service.py
COPY docker/media.py ./
USER romaai
EXPOSE 8092
CMD ["python", "-m", "uvicorn", "media:app", "--host", "0.0.0.0", "--port", "8092"]
