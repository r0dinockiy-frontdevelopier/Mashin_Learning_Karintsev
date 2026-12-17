# Карта проекта RomaAI

Репозиторий содержит две связанные части: desktop-приложение для лабораторных работ и отдельный Docker-модуль курсовой работы. Desktop-код сохранён специально, чтобы пользователь мог проверить лабораторные № 1–4; Docker не требует запуска desktop и предназначен для демонстрации сопоставления зоотоваров.

## 1. База desktop-приложения Open WebUI

Это исходная платформа, на которой собирается настольное окно и базовая навигация. Файлы этой группы не являются предметной моделью курсовой:

| Путь | Назначение |
| --- | --- |
| `src/main/index.ts`, `src/main/utils/` | главный процесс, запуск локальных служб и системные утилиты |
| `src/preload/` | безопасный мост между главным процессом и renderer |
| `src/renderer/src/lib/components/Main/` | базовые экраны подключений и настроек |
| `src/renderer/src/lib/i18n/` | переводы интерфейса |
| `electron.vite.config.ts`, `electron-builder.yml`, `src/renderer/index.html` | сборка и запуск desktop-приложения |
| `package.json`, `package-lock.json` | зависимости и команды Electron/Svelte-приложения |

Эти файлы сохранены для воспроизводимости лабораторной работы по развёртыванию платформы. Они не входят в Docker-образ курсового модуля: Docker собирается через отдельный `docker/frontend-package.json`.

## 2. Собственные дополнения для лабораторных работ

Эти файлы добавлены или изменены для лабораторных сценариев Chat/RAG, Voice, Foto и Video:

| Путь | Лабораторный сценарий |
| --- | --- |
| `src/renderer/src/lib/components/RomaShell.svelte` | оболочка RomaAI и переключение вкладок |
| `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`, `src/main/roma-voice.ts` | голосовой режим и локальное озвучивание |
| `src/renderer/src/lib/components/RomaFotoWorkspace.svelte`, `src/renderer/src/Vision.svelte`, `src/preload/vision-preload.ts` | загрузка фото и обработка YOLO |
| `src/renderer/src/lib/components/RomaVideoWorkspace.svelte`, `scripts/wav2lip-*` | генерация видео с липсингом |
| `scripts/piper-*`, `scripts/f5-tts-*` | Piper и подготовка F5-TTS |
| `scripts/yolo-*`, `scripts/wav2lip-*` | локальные сервисы компьютерного зрения и видео |
| `scripts/provision-rag.mjs`, `knowledge/` | база знаний и сценарий RAG |
| `docs/labs/`, `tests/roma-*`, `tests/voice*`, `tests/vision*` | отчёт, скриншоты и проверки лабораторных |

## 3. Курсовой модуль сопоставления зоотоваров

Это собственная предметная часть курсового проекта:

| Путь | Назначение |
| --- | --- |
| `scripts/pet_matching/core.py` | нормализация, признаки, поиск кандидатов и решения |
| `scripts/pet_matching/train.py` | подготовка корпуса и обучение классификатора |
| `scripts/pet_matching/worker.py` | одноразовый JSON-протокол вычисления |
| `scripts/pet_matching/assets/` | модель `pet-match-1.0`, синтетические каталоги Ozon/WB и отчёты |
| `scripts/pet_web_server.py` | локальный HTTP API контейнерной версии |
| `src/main/pet-matching.ts`, `src/shared/pet-matching.ts` | подключение курсового модуля в desktop-режиме |
| `src/renderer/src/lib/components/RomaProductsWorkspace.svelte` | вкладка «Зоотовары» в desktop-режиме |
| `web/` | самостоятельный браузерный интерфейс для Docker |
| `Dockerfile`, `compose.yaml`, `docker/` | сборка и запуск демонстрационного контейнера |
| `docs/coursework/`, `docs/presentation/` | курсовая работа, приложение со ссылками и презентация |
| `tests/test_pet_matching.py`, `tests/test_pet_web.py`, `tests/test_marketplace_data.py` | проверки ядра, API и учебных данных |

## 4. Что запускать пользователю

- Для лабораторных: `npm ci`, затем сценарий desktop из `docs/labs/README.md`. Для отдельных функций нужны локальные зависимости, перечисленные в отчёте.
- Для курсовой: `docker compose up -d --build --wait`, затем открыть `http://localhost:8095`. Этот путь использует только `web/`, Python-модель и Docker-файлы.

Синтетические каталоги Ozon/WB не являются официальными выгрузками маркетплейсов. Реальные данные в репозитории не хранятся.
