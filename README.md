# RomaAI — лабораторные работы и сопоставление зоотоваров

В одном окне доступны Chat с поиском по документам, голосовой диалог, распознавание объектов на фото, создание ролика по портрету и сопоставление каталогов Ozon и Wildberries.

## Запуск одной командой без клонирования

Включите Linux-контейнеры в Docker Desktop и выполните в PowerShell

```powershell
curl.exe -fsSL https://raw.githubusercontent.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev/main/docker/compose.registry.yaml | docker compose -p romaai -f - up -d --wait
```

В Linux и macOS замените `curl.exe` на `curl`. Нужны Docker с Compose v2 и доступ в интернет для получения образов и моделей. Для запуска на CPU рекомендуется выделить Docker 12–16 ГБ оперативной памяти и оставить 30 ГБ на диске. Первая загрузка занимает несколько гигабайт. Дождитесь завершения команды и откройте **[http://localhost:8095](http://localhost:8095)**.

Команда запускает один проект Compose из пяти контейнеров. На компьютере не требуется устанавливать Git, Python, Node.js, Ollama или Electron. Браузер обращается только к порту 8095. Для записи голоса разрешите доступ к микрофону на localhost.

| Контейнер | Что выполняет |
| --- | --- |
| `romaai` | Веб-интерфейс, обработка запросов, поиск по документам, сопоставление каталогов и экспорт CSV |
| `openwebui` | Запросы к языковой модели из Chat и Voice |
| `ollama` | Генерация ответа с Qwen2.5 3B и расчёт векторов с Qwen3 Embedding 4B |
| `postgres` | PostgreSQL с pgvector для семантического поиска |
| `vision` | Обработка фото с YOLO11n, речи с Whisper и Piper, видео с Wav2Lip |

[Проверка вкладок и устранение ошибок](docs/docker.md) · [Карта проекта](#карта-проекта)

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

Веб-версия запускается в Docker. Настольная версия использует Electron. Веб-интерфейс расположен в `web/`, поиск по документам реализован в `scripts/docker_rag.py`, мультимедийный сервер находится в `docker/media.py`.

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
