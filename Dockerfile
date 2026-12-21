FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY docker/frontend-package.json package.json
COPY docker/frontend-package-lock.json package-lock.json
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY vite.web.config.mjs ./
COPY web ./web
RUN npm run build:web

FROM python:3.11-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ROMAAI_DATA_DIR=/data ROMAAI_CATALOG_DIR=/project OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
WORKDIR /app
COPY docker/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home romaai && mkdir /data && chown romaai:romaai /data
COPY --from=frontend /app/dist-web ./dist-web
COPY scripts/pet_matching ./scripts/pet_matching
COPY scripts/pet_web_server.py scripts/docker_rag.py ./scripts/
COPY LICENSE ./LICENSE
COPY . /project
RUN chown -R romaai:romaai /project
USER romaai
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health',timeout=8)"
CMD ["python", "scripts/pet_web_server.py"]
