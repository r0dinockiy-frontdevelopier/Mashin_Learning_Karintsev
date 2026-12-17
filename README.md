# RomaAI — сопоставление зоотоваров

Standalone-приложение курсовой работы: оно принимает два каталога товаров, находит вероятные соответствия, показывает причины решения и оставляет неоднозначные пары человеку.

В репозитории также сохранена desktop-часть RomaAI для проверки лабораторных работ. Границы исходной платформы, лабораторных дополнений и курсового модуля описаны в разделе [«Карта проекта»](#карта-проекта).

![Рабочее пространство RomaAI](docs/assets/products-workspace.png)

## Возможности

- импорт CSV/XLSX до 2 000 товаров и 8 МБ;
- сопоставление названий, брендов, категорий, веса, фасовки и вариантов;
- три состояния результата: совпадение, ручная проверка, без совпадения;
- просмотр кандидатов и ручное подтверждение/отклонение;
- экспорт текущих решений в CSV;
- сохранение сессии в Docker-томе;
- учебный сценарий с синтетическими каталогами Ozon и Wildberries.

Сами учебные каталоги находятся в корне проекта: [ozon-synthetic.csv](ozon-synthetic.csv) и [wb-synthetic.csv](wb-synthetic.csv). Служебные эталоны, манифест и результаты оценки хранятся в `scripts/pet_matching/assets/marketplaces/`.

## Быстрый запуск

Нужен Docker Desktop с Linux-контейнерами:

```powershell
docker compose up -d --build --wait
```

Это единственная обязательная команда: Compose сам соберёт `romaai`, запустит Open WebUI, PostgreSQL и Ollama, а служебный контейнер `ollama-models` автоматически загрузит модели Qwen при первом запуске. После завершения откройте в браузере [http://localhost:8095](http://localhost:8095).

Подробный сценарий показа и перенос готового образа описаны в [docs/docker.md](docs/docker.md).

### Запуск без скачивания репозитория

Не нужно клонировать проект или устанавливать Node.js/Python. При наличии только Docker Desktop выполните в PowerShell одну команду — она скачает Compose-конфигурацию и готовый образ RomaAI из GitHub:

```powershell
(Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev/main/docker/compose.registry.yaml).Content | docker compose -f - up -d --wait
```

Затем откройте [http://localhost:8095](http://localhost:8095). Исходный код на компьютер при этом не загружается. Образ публикуется автоматически из ветки `main` через GitHub Actions.

## Общий Docker-стенд: лабораторные и курсовая

Из корня проекта запустите все сервисы одной командой:

```powershell
docker compose up -d --build --wait
```

После запуска откройте [http://localhost:8095](http://localhost:8095). Отдельно выполнять `ollama pull`, `npm ci` или запускать Electron для демонстрации Docker-версии не требуется: модели загружаются контейнером `ollama-models`, а интерфейс открывается в браузере.

Основной сценарий показа — единый интерфейс RomaAI на `http://localhost:8095`: в одной вкладке браузера доступны Chat, Voice, Foto, Video и «Зоотовары». Веб-вкладки используют same-origin API-прокси контейнера, поэтому навигация и формы не открывают отдельные окна. Для RAG скрипт подготовки использует `ROMAWEBUI_OLLAMA_PROBE_URL`: из Windows Ollama доступен через localhost, а внутри Open WebUI — по адресу `http://ollama:11434`.

| Сервис | Назначение | Порт на компьютере |
| --- | --- | ---: |
| `romaai` | единый браузерный интерфейс всех лабораторных и курсового сопоставления; API-прокси | 8095 |
| `openwebui` | backend чата и RAG для лабораторных | 8080 |
| `ollama` | Qwen 2.5 и Qwen3-эмбеддинги | 11434 |
| `ollama-models` | одноразовая загрузка моделей Qwen при первом запуске | — |
| `vision` | изолированный YOLO11n-сервис для вкладки Foto | внутренний 8092 |
| `postgres` | PostgreSQL с расширением pgvector для RAG | 55432 |

Voice, Foto и Video в браузере используют те же локальные сервисы Piper/F5-TTS, Whisper, YOLO и Wav2Lip через адреса `ROMAAI_TTS_URL`, `ROMAAI_VOICE_URL`, `ROMAAI_VISION_URL` и `ROMAAI_VIDEO_URL` (в Compose по умолчанию — `host.docker.internal`). Запись Voice сначала переводится в WAV в браузере и отправляется через `/api/transcribe`, поэтому Open WebUI не нужен `ffprobe` для WebM. На Windows эти сервисы запускает desktop-компаньон по запросу; их исходники и bootstrap-скрипты находятся в `scripts/`. Поэтому порт `8095` остаётся единым входом, а тяжёлые модели не дублируются в курсовом образе.

Если Docker сообщает, что занят порт `11434`, `55432` или `8080`, сначала посмотрите владельца: `docker ps --format "table {{.Names}}\\t{{.Ports}}"`. Остановите только старый стенд этого проекта, затем повторите `docker compose up -d --build --wait`; том `ollama-data` сохраняет уже загруженные модели.

## Desktop для лабораторных

Для лабораторных и курсовой используется один desktop-режим: боковая навигация RomaAI переключает Chat/RAG, Voice, Foto, Video и «Зоотовары» без открытия отдельных приложений. Зависимости Chat/RAG запускаются Docker Compose, а Electron-оболочка на Windows подключается к ним по `127.0.0.1:8080`. Установите зависимости командой `npm ci`, затем следуйте [отчёту лабораторных](docs/labs/README.md).

## Структура проекта

```text
web/                         Svelte-интерфейс курсового модуля
scripts/pet_matching/        нормализация, признаки, модель и оценки
scripts/pet_web_server.py    локальный HTTP API
docker/                      зависимости и переносимый compose-файл
config/                      настройки ESLint и Prettier
tests/                       тесты ядра, API и интерфейса
docs/coursework/             исходники и материалы курсовой
docs/labs/                   общий отчёт по лабораторным работам
docs/presentation/           презентация и демонстрационные материалы
```

## Карта проекта

В репозитории есть две связанные части: desktop-приложение для лабораторных работ и Docker-стенд с backend-сервисами и курсовым модулем. Desktop-код сохранён специально для проверки лабораторных № 1–4; compose запускает Open WebUI, Ollama, pgvector и курсовой web-модуль, а исходный проект дополнительно доступен в `/project`.

### База desktop-приложения Open WebUI

Эти файлы относятся к исходной платформе и не являются предметной моделью курсовой:

| Пути | Назначение |
| --- | --- |
| `src/main/index.ts`, `src/main/utils/` | главный процесс и системные утилиты |
| `src/preload/` | безопасный мост между главным процессом и renderer |
| `src/renderer/src/lib/components/Main/`, `src/renderer/src/lib/i18n/` | базовые экраны и переводы |
| `electron.vite.config.ts`, `electron-builder.yml`, `src/renderer/index.html` | сборка и запуск desktop-приложения |
| `package.json`, `package-lock.json` | зависимости и команды Electron/Svelte |

### Собственные дополнения лабораторных № 1–4

| Пути | Сценарий |
| --- | --- |
| `src/renderer/src/lib/components/RomaShell.svelte` | оболочка RomaAI и навигация |
| `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`, `src/main/roma-voice.ts` | Voice и локальное озвучивание |
| `src/renderer/src/lib/components/RomaFotoWorkspace.svelte`, `src/renderer/src/Vision.svelte`, `src/preload/vision-preload.ts` | Foto и YOLO |
| `src/renderer/src/lib/components/RomaVideoWorkspace.svelte`, `scripts/wav2lip-*` | Video и липсинг |
| `scripts/piper-*`, `scripts/f5-tts-*`, `scripts/yolo-*`, `scripts/provision-rag.mjs`, `knowledge/` | локальные модели и RAG |
| `docs/labs/`, `tests/roma-*`, `tests/voice*`, `tests/vision*` | отчёт, скриншоты и проверки лабораторных |

### Курсовой модуль сопоставления зоотоваров

| Пути | Назначение |
| --- | --- |
| `scripts/pet_matching/` | нормализация, признаки, обучение и сохранённая модель `pet-match-1.0` |
| `scripts/pet_web_server.py` | локальный HTTP API контейнерной версии |
| `src/main/pet-matching.ts`, `src/shared/pet-matching.ts` | подключение модуля в desktop-режиме |
| `src/renderer/src/lib/components/RomaProductsWorkspace.svelte` | вкладка «Зоотовары» desktop-приложения |
| `web/` | самостоятельный браузерный интерфейс Docker-модуля |
| `Dockerfile`, `compose.yaml`, `docker/` | сборка и запуск демонстрационного контейнера |
| `docs/coursework/`, `docs/presentation/` | текст курсовой, приложение со ссылками и презентация |
| `tests/test_pet_matching.py`, `tests/test_pet_web.py`, `tests/test_marketplace_data.py` | проверки ядра, API и учебных данных |

Для лабораторных запустите общий Compose-стенд и desktop-сценарий из [отчёта лабораторных](docs/labs/README.md). Для курсовой откройте `http://localhost:8095`. Синтетические каталоги Ozon/Wildberries — учебный пример, официальные выгрузки в репозитории не хранятся.

## Модель

`pet-match-1.0` — сохранённая логистическая регрессия на 26 признаках: символьное TF-IDF-сходство, Жаккар, сходство последовательностей, совпадения и конфликты атрибутов, доля неизвестных полей. Модель и словарь хранятся в `scripts/pet_matching/assets/model.json`; запуск интерфейса не переобучает её.

Учебный эксперимент использует синтетические данные. Названия Ozon и Wildberries обозначают стороны сценария, а не официальные выгрузки маркетплейсов.

## Локальная проверка без Docker

```powershell
py -3 -m venv .venv-pet-matching
$python = ".venv-pet-matching/Scripts/python.exe"
& $python -m pip install -r scripts/pet_matching/requirements.txt
& $python scripts/pet_matching/evaluate.py
& $python scripts/pet_matching/evaluate_marketplaces.py
python -m unittest discover -s tests -p "test_pet_matching.py"
python -m unittest discover -s tests -p "test_pet_web.py"
npm run build:web
npm run test:ui
```

## Документы защиты

- [Курсовая работа](<Курсовая работа — сопоставление зоотоваров — итог.docx>)
- [Отчёт по лабораторным работам 1–4](<Отчёт по лабораторным работам 1–4.docx>)
- [Презентация](Курсовая_работа_Каринцев_Презентация.pptx)
- [Исходники и сборка курсовой](docs/coursework/README.md)
- [Развёртывание в Docker](docs/docker.md)
- [Отчёт по лабораторным работам](docs/labs/README.md)
- [Презентация RomaAI](docs/presentation/README.md)

## Лицензия

Исходный код и материалы этого учебного проекта распространяются для демонстрации курсовой работы. Файл [LICENSE](LICENSE) сохраняется в образе и репозитории как лицензионное уведомление для использованных компонентов.
