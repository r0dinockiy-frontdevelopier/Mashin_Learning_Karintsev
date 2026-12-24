# RomaAI — лабораторные работы № 1–4 и курсовая работа

В едином интерфейсе RomaAI представлены четыре лабораторные работы и курсовая работа по машинному обучению. Все разделы доступны в браузере после [запуска одной командой](#запуск-одной-командой-без-клонирования).

| Работа | Вкладка | Содержание |
| --- | --- | --- |
| Лабораторная работа № 1 | **Chat** | Развёртывание Open WebUI и диалог с локальной моделью Qwen |
| Лабораторная работа № 2 | **Chat** | Поиск по [базе знаний](knowledge/) и формирование ответа с учётом найденного документа (RAG) |
| Лабораторная работа № 3 | **Voice** | Распознавание устного вопроса и озвучивание ответа |
| Лабораторная работа № 4 | **Foto**, **Video** | Выделение объектов на фотографии и создание видеоролика с синхронизацией движения губ и речи |
| Курсовая работа | **Зоотовары** | Автоматическое сопоставление идентичных зоотоваров на различных маркетплейсах |

В рамках **курсовой работы** самостоятельно разработан модуль сопоставления зоотоваров. Для подготовки данных создан генератор синтетических каталогов. Реализованы нормализация характеристик товаров и расчёт признаков сходства. На размеченных парах карточек обучена модель логистической регрессии. Качество сопоставления оценено на отдельной тестовой выборке.

В [карте проекта](#карта-проекта) указаны компоненты исходной платформы Open WebUI Desktop, собственные разработки для лабораторных работ и файлы курсовой работы.

[Учебные каталоги](#обучающие-данные-и-примеры) · [Модель сопоставления](#модель-сопоставления-зоотоваров) · [Документы защиты](#документы-защиты)

## Запуск одной командой без клонирования

Для запуска необходимы Docker с Compose v2 и доступ в интернет для загрузки образов и моделей. Для работы на процессоре рекомендуется выделить Docker 12–16 ГБ оперативной памяти и предусмотреть 30 ГБ свободного места на диске.

**Windows.** Для запуска из PowerShell необходимо включить режим Linux-контейнеров в Docker Desktop и выполнить одну команду.

```powershell
curl.exe -fsSL https://raw.githubusercontent.com/r0dinockiy-frontdevelopier/Mashin_Learning_Karintsev/main/docker/compose.registry.yaml | docker compose -p romaai -f - up -d --wait
```

**Linux и macOS.** Используется та же команда с `curl` вместо `curl.exe`.

После завершения команды интерфейс доступен по адресу **[http://localhost:8095](http://localhost:8095)**. Для голосового ввода потребуется разрешение браузера на доступ к микрофону для сайта `localhost`.

В составе одного проекта Docker Compose предусмотрено пять контейнеров. Для доступа к интерфейсу опубликован только порт 8095. Отдельная установка Git, Python, Node.js, Ollama и Electron не требуется.

| Контейнер | Назначение |
| --- | --- |
| `romaai` | Веб-интерфейс, обработка запросов, поиск по документам, сопоставление каталогов и экспорт CSV |
| `openwebui` | Передача запросов из разделов Chat и Voice языковой модели |
| `ollama` | Генерация ответов с помощью Qwen2.5 3B и расчёт векторных представлений текста с помощью Qwen3 Embedding 4B |
| `postgres` | Хранение документов и векторов в PostgreSQL с расширением pgvector |
| `vision` | Распознавание объектов (YOLO11n), распознавание и синтез речи (Whisper и Piper), синхронизация движения губ с речью (Wav2Lip) |

[Проверка вкладок и устранение ошибок при запуске](docs/docker.md)

## Возможности модуля «Зоотовары»

**Для проверки на учебных данных** достаточно выбрать **«Зоотовары» → «Учебный пример»**. Оба каталога включены в образ Docker. Загрузка и сопоставление выполняются автоматически.

**Для сравнения собственных каталогов** предусмотрен импорт двух файлов CSV или XLSX. Ограничения для каждого файла составляют 2 000 карточек и 8 МБ. После загрузки доступна команда **«Сопоставить товары»**.

Для каждой позиции каталога A в таблице указано решение. При наличии подходящей карточки из каталога B рядом приведены название товара и оценка сходства. При ручной проверке можно подтвердить или отклонить совпадение либо выбрать другую карточку. Решения сохраняются в томе Docker и доступны для экспорта в CSV.

![Сопоставление каталогов Ozon и Wildberries на вкладке «Зоотовары»](docs/assets/products-workspace.png)

### Результаты учебного примера

В таблице приведены [результаты сопоставления](scripts/pet_matching/assets/marketplaces/matching-results.csv) 240 карточек Ozon с 256 карточками Wildberries до ручной проверки.

| Решение | Число карточек каталога A |
| --- | ---: |
| Совпадение | 115 |
| Нужна проверка | 57 |
| Без совпадения | 68 |
| **Всего** | **240** |

## Обучающие данные и примеры

Для эксперимента подготовлены синтетические данные с вымышленными названиями, артикулами и ценами. Обозначения Ozon и Wildberries использованы для двух учебных каталогов. Сбор данных с сайтов маркетплейсов не проводился.

### Данные для обучения и оценки

В [`scripts/pet_matching/assets/training-corpus.jsonl`](scripts/pet_matching/assets/training-corpus.jsonl) сохранены 432 карточки для 144 товаров. Для каждого товара подготовлено по три варианта описания.

Разбиение выполнено по семействам товаров. Из 36 семейств для обучения выделено 24, для подбора порога совпадения — 6, для итоговой проверки — 6. Состав выборок и значения метрик приведены в [`scripts/pet_matching/assets/evaluation.json`](scripts/pet_matching/assets/evaluation.json).

### Каталоги для проверки в интерфейсе

Два файла для встроенного учебного примера расположены **в корне репозитория**. Для ручной загрузки также подготовлена пара небольших каталогов.

| Набор данных | Каталог A | Каталог B |
| --- | --- | --- |
| Учебный пример | [`ozon-synthetic.csv`](ozon-synthetic.csv) · 240 карточек | [`wb-synthetic.csv`](wb-synthetic.csv) · 256 карточек |
| Небольшой пример | [`scripts/pet_matching/assets/catalog-a.csv`](scripts/pet_matching/assets/catalog-a.csv) | [`scripts/pet_matching/assets/catalog-b.csv`](scripts/pet_matching/assets/catalog-b.csv) |

В каталоге [`scripts/pet_matching/assets/marketplaces/`](scripts/pet_matching/assets/marketplaces/) размещены [эталонные соответствия](scripts/pet_matching/assets/marketplaces/ground-truth.json), [результаты по каждой карточке](scripts/pet_matching/assets/marketplaces/row-evaluation.json) и [сводная оценка качества](scripts/pet_matching/assets/marketplaces/evaluation.json).

## Модель сопоставления зоотоваров

Для оценки вероятности совпадения двух карточек выбрана логистическая регрессия из библиотеки scikit-learn. В модели `pet-match-1.0` использовано 26 признаков, включая сходство названий по TF-IDF и коэффициенту Жаккара, совпадения и расхождения характеристик, а также долю незаполненных полей.

В первой паре учебного примера объём наполнителя указан в разных единицах измерения. В каталоге Ozon указано 5 000 мл, в каталоге Wildberries — 5 л. После пересчёта получен одинаковый объём. Количество упаковок проверено отдельно — по три в обоих предложениях.

| Этап | Реализация |
| --- | --- |
| Подготовка размеченных данных и обучение модели | [`train.py`](scripts/pet_matching/train.py) |
| Нормализация названий, брендов, категорий, массы, объёма и фасовки, расчёт признаков и сопоставление | [`core.py`](scripts/pet_matching/core.py) |
| Формирование учебных каталогов Ozon и Wildberries | [`generate_marketplaces.py`](scripts/pet_matching/generate_marketplaces.py) |
| Оценка качества на тестовой выборке и демонстрационных каталогах | [`evaluate.py`](scripts/pet_matching/evaluate.py) и [`evaluate_marketplaces.py`](scripts/pet_matching/evaluate_marketplaces.py) |

Параметры обученной модели и словарь TF-IDF сохранены в [`scripts/pet_matching/assets/model.json`](scripts/pet_matching/assets/model.json). Повторное обучение при запуске интерфейса не требуется.

## Настольное приложение

Для Windows предусмотрена версия RomaAI на базе Electron с теми же разделами в боковом меню. Для запуска из исходников необходимы установка зависимостей командой `npm ci` и запуск сервисов из корневого файла [`compose.yaml`](compose.yaml). В этой конфигурации для подключения к Open WebUI используется адрес `127.0.0.1:8080`.

Порядок запуска настольной версии приведён в [материалах лабораторных работ](docs/labs/README.md).

## Структура проекта

```text
web/                         единый веб-интерфейс лабораторных работ и курсовой работы
src/                         настольное приложение на базе Electron
scripts/pet_matching/        подготовка данных, обучение и оценка модели
scripts/pet_web_server.py    HTTP API веб-версии
knowledge/                   документы для поиска по базе знаний
docker/                      образы, зависимости и конфигурация Docker Compose
config/                      настройки ESLint и Prettier
tests/                       проверки алгоритмов, API и интерфейса
docs/coursework/             материалы курсовой работы
docs/labs/                   материалы лабораторных работ
docs/presentation/           презентация и демонстрационные материалы
```

## Карта проекта

### Исходная платформа Open WebUI Desktop

В качестве основы настольного приложения использован проект [Open WebUI Desktop](https://github.com/open-webui/desktop).

| Путь | Назначение |
| --- | --- |
| `src/main/index.ts`, `src/main/utils/` | Главный процесс Electron и системные утилиты |
| `src/preload/` | Обмен данными между главным процессом и интерфейсом |
| `src/renderer/src/lib/components/Main/`, `src/renderer/src/lib/i18n/` | Базовые экраны и локализация |
| `electron.vite.config.ts`, `electron-builder.yml`, `src/renderer/index.html` | Сборка и запуск настольного приложения |
| `package.json`, `package-lock.json` | Команды запуска и зависимости Electron и Svelte |

### Общий интерфейс и запуск в Docker

| Путь | Назначение |
| --- | --- |
| [`web/src/App.svelte`](web/src/App.svelte), [`web/src/components/`](web/src/components/) | Навигация и вкладки веб-версии RomaAI |
| [`scripts/pet_web_server.py`](scripts/pet_web_server.py) | Обработка запросов из всех вкладок |
| [`Dockerfile`](Dockerfile), [`docker/vision.Dockerfile`](docker/vision.Dockerfile) | Сборка образов веб-приложения и мультимедийного сервиса |
| [`docker/compose.registry.yaml`](docker/compose.registry.yaml), [`compose.yaml`](compose.yaml) | Запуск из опубликованных образов и сборка из исходников соответственно |
| [`tests/docker_browser.py`](tests/docker_browser.py) | Проверка вкладок в браузере после развёртывания |

### Собственные разработки для лабораторных работ № 1–4

| Путь | Назначение |
| --- | --- |
| `src/renderer/src/lib/components/RomaShell.svelte` | Навигация между разделами настольного приложения |
| `scripts/docker_rag.py`, `scripts/provision-rag.mjs`, `knowledge/` | Подготовка базы знаний и поиск документов для Chat и Voice |
| `docker/media.py` | Подключение моделей обработки речи, изображений и видео к веб-версии |
| `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`, `src/main/roma-voice.ts`, `scripts/piper-*`, `scripts/f5-tts-*` | Голосовой диалог и настройка озвучивания в настольной версии |
| `src/renderer/src/lib/components/RomaFotoWorkspace.svelte`, `src/renderer/src/Vision.svelte`, `src/preload/vision-preload.ts`, `scripts/yolo-*` | Распознавание объектов и отрисовка рамок |
| `src/renderer/src/lib/components/RomaVideoWorkspace.svelte`, `scripts/wav2lip-*` | Создание ролика по портрету и речи |
| `docs/labs/`, `tests/roma-*`, `tests/voice*`, `tests/vision*` | Материалы отчёта, снимки экрана и автоматические проверки |

### Собственные разработки для курсовой работы

| Путь | Назначение |
| --- | --- |
| [`scripts/pet_matching/`](scripts/pet_matching/) | Подготовка каталогов, обучение модели и сопоставление карточек |
| `src/main/pet-matching.ts`, `src/shared/pet-matching.ts` | Интеграция модуля в настольное приложение |
| `src/renderer/src/lib/components/RomaProductsWorkspace.svelte` | Вкладка «Зоотовары» в настольном приложении |
| [`web/src/components/RomaProductsWorkspace.svelte`](web/src/components/RomaProductsWorkspace.svelte) | Вкладка «Зоотовары» в браузере |
| `tests/test_pet_matching.py`, `tests/test_pet_web.py`, `tests/test_marketplace_data.py` | Проверка алгоритма сопоставления, API и учебных данных |
| `docs/coursework/`, `docs/presentation/` | Материалы курсовой работы и презентации |

## Локальная проверка без Docker

Для оценки модели и проверки API необходим Python 3. Команды рассчитаны на запуск в PowerShell из корня репозитория.

```powershell
py -3 -m venv .venv-pet-matching
$python = ".venv-pet-matching/Scripts/python.exe"
& $python -m pip install -r scripts/pet_matching/requirements.txt
& $python scripts/pet_matching/evaluate.py
& $python scripts/pet_matching/evaluate_marketplaces.py
& $python -m unittest discover -s tests -p "test_pet_matching.py"
& $python -m unittest discover -s tests -p "test_pet_web.py"
```

Для сборки и проверки веб-интерфейса необходимы Node.js и зависимости проекта, установленные командой `npm ci`.

```powershell
npm run build:web
npm run test:ui
```

## Документы защиты

| Работа | Готовый документ | Исходные материалы |
| --- | --- | --- |
| Курсовая работа | [Пояснительная записка (DOCX)](<Курсовая работа — сопоставление зоотоваров — итог.docx>) | [Материалы и порядок сборки](docs/coursework/README.md) |
| Лабораторные работы № 1–4 | [Общий отчёт (DOCX)](<Отчёт по лабораторным работам 1–4.docx>) | [Материалы лабораторных работ](docs/labs/README.md) |
| Презентация курсовой работы | [Презентация (PPTX)](Курсовая_работа_Каринцев_Презентация.pptx) | [Материалы презентации](docs/presentation/README.md) |

## Лицензия

Текст лицензии GNU Affero General Public License версии 3 приведён в файле [`LICENSE`](LICENSE).
