# Запуск общего стенда RomaAI в Docker

Compose-стенд поднимает backend-зависимости общего приложения: Open WebUI для Chat/RAG, Ollama, PostgreSQL с pgvector и единый API/UI RomaAI. На `http://localhost:8095` боковая навигация переключает Chat, Voice, Foto, Video и «Зоотовары» в одном браузерном интерфейсе.

## Запуск

Нужен Docker Desktop с Linux-контейнерами. Из корня репозитория выполните одну команду:

```powershell
docker compose up -d --build --wait
```

Контейнер `ollama-models` автоматически загружает `qwen2.5:3b` и `qwen3-embedding:4b` в общий том Ollama. После завершения откройте **http://localhost:8095**. Для Docker-показа не нужны отдельные команды `ollama pull`, `npm ci` и запуск Electron.

## Запуск без репозитория

Если нужно показать проект на чужом компьютере, клонировать репозиторий не требуется. Нужен только Docker Desktop и PowerShell:

```powershell
(Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev/main/docker/compose.registry.yaml).Content | docker compose -f - up -d --wait
```

Команда получает только Compose-конфигурацию и готовый образ `ghcr.io/r0dinockiy-frontdevelopier/mashin-learning-karintsev:main`; исходники проекта на компьютер не устанавливаются. После запуска откройте **http://localhost:8095**. При первом запуске Docker также загрузит модели Ollama, поэтому потребуется свободное место и время на скачивание.

В Docker единый интерфейс доступен на **http://localhost:8095**. Команда `npm run dev` нужна только для отдельной проверки Electron-оболочки лабораторных работ. Chat/Voice/Foto/Video используют same-origin маршруты `/api/chat`, `/api/transcribe`, `/api/vision` и `/api/video`; Chat подключается к `openwebui`, Foto — к контейнеру `vision` с YOLO11n. Текст в Video автоматически озвучивается через `ROMAAI_TTS_URL`, а Voice отправляет нормализованный WAV в локальный Whisper. Если локальный сервис Voice или Video не запущен, вкладка показывает его фактическое состояние, а не зависает.

### Сервисы Compose

| Сервис | Назначение | Порт |
| --- | --- | ---: |
| `romaai` | единый интерфейс лабораторных и курсового модуля, API-прокси | 8095 |
| `openwebui` | Open WebUI backend для Chat/RAG | 8080 |
| `ollama` | локальные модели Qwen | 11434 |
| `ollama-models` | одноразовая загрузка моделей Qwen | — |
| `vision` | изолированный YOLO11n-сервис для Foto | внутренний 8092 |
| `postgres` | PostgreSQL + pgvector для векторного индекса | 55432 |

Именованные тома `ollama-data`, `romaai-postgres-data`, `openwebui-data` и `romaai-data` сохраняют модели, RAG и сессии.

При ошибке «port is already allocated» проверьте владельца командой `docker ps --format "table {{.Names}}\\t{{.Ports}}"`. Останавливайте только старые контейнеры этого проекта; `docker compose down -v` не используйте, если нужно сохранить модели и данные.

Если порт занят:

```powershell
$env:ROMAAI_PORT=8096
docker compose up -d --build --wait
```

## Сценарий показа

1. Откройте **http://localhost:8095** и нажмите «Учебный пример» — загрузятся корневые файлы `ozon-synthetic.csv` и `wb-synthetic.csv` на 240 и 256 карточек.
2. Дождитесь результата: 115 совпадений, 57 строк для проверки, 68 без совпадения.
3. Раскройте строку для проверки, выберите кандидата и подтвердите или отклоните решение.
4. Нажмите «Экспорт CSV».
5. Обновите страницу: сессия восстанавливается из тома Docker.

Учебные каталоги полностью синтетические и не являются официальными выгрузками площадок.

## Сохранение данных

Сессия записывается в `/data/session.json`; именованный том `romaai-data` переживает остановку и обычный `docker compose down`.

```sh
docker compose ps
docker compose logs --tail=50 romaai
docker compose stop
docker compose start --wait
```

Команда `docker compose down -v` удаляет том вместе с сохранённой сессией.

## Перенос готового образа

Для показа без сборки можно передать образ архивом:

```sh
docker image save -o romaai-products.tar romaai-products:local
docker image load -i romaai-products.tar
docker compose up -d --no-build --pull never --wait
```

Готовый комплект Windows находится в `dist/romaai-docker` и содержит архив образа, `compose.yaml` и `Запуск.cmd`.

## Лабораторные материалы внутри контейнера

После запуска весь проект можно получить одной командой:

```sh
docker cp <имя-контейнера>:/project ./RomaAI-project
```

Карта проекта с границами базовой desktop-платформы, лабораторных дополнений и курсового модуля находится в корневом `README.md`. Исходники desktop-оболочки доступны в `/project`, а само окно Electron запускается на Windows командой `npm run dev`, подключаясь к контейнерному backend на порту 8080. Локальные мультимедийные сервисы Piper, YOLO и Wav2Lip запускаются Electron по запросу на Windows.

## Проверки

```sh
npm run build:web
python -m unittest discover -s tests -p "test_pet_matching.py"
python -m unittest discover -s tests -p "test_pet_web.py"
```

`Dockerfile` собирает фронтенд в Node-стадии, затем переносит статические файлы и Python API в небольшой образ `python:3.11-slim-bookworm`. Контейнер запускается от непривилегированного пользователя, публикует только локальный порт и проверяет готовность по `/health`.
