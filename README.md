# RomaAI — сопоставление зоотоваров

Standalone-приложение курсовой работы: оно принимает два каталога товаров, находит вероятные соответствия, показывает причины решения и оставляет неоднозначные пары человеку.

В репозитории также сохранена desktop-часть RomaAI для проверки лабораторных работ. Границы исходной платформы, лабораторных дополнений и курсового модуля описаны в [карте проекта](docs/PROJECT_MAP.md).

![Рабочее пространство RomaAI](docs/assets/products-workspace.png)

## Возможности

- импорт CSV/XLSX до 2 000 товаров и 8 МБ;
- сопоставление названий, брендов, категорий, веса, фасовки и вариантов;
- три состояния результата: совпадение, ручная проверка, без совпадения;
- просмотр кандидатов и ручное подтверждение/отклонение;
- экспорт текущих решений в CSV;
- сохранение сессии в Docker-томе;
- учебный сценарий с синтетическими каталогами Ozon и Wildberries.

## Быстрый запуск

Нужен Docker Desktop с Linux-контейнерами:

```powershell
docker compose up -d --build --wait
Start-Process http://localhost:8095
```

Подробный сценарий показа и перенос готового образа описаны в [docs/docker.md](docs/docker.md).

## Desktop для лабораторных

Для лабораторных работ используется desktop-режим с Chat/RAG, Voice, Foto и Video. Установите зависимости командой `npm ci`, затем следуйте [отчёту лабораторных](docs/labs/README.md). Эти сервисы не входят в Docker-образ курсового модуля.

## Структура проекта

```text
web/                         Svelte-интерфейс курсового модуля
scripts/pet_matching/        нормализация, признаки, модель и оценки
scripts/pet_web_server.py    локальный HTTP API
docker/                      зависимости и переносимый compose-файл
tests/                       тесты ядра, API и интерфейса
docs/coursework/             исходники и материалы курсовой
docs/labs/                   общий отчёт по лабораторным работам
docs/presentation/           презентация и демонстрационные материалы
```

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

- [Курсовая работа](docs/coursework/README.md)
- [Развёртывание в Docker](docs/docker.md)
- [Отчёт по лабораторным работам](docs/labs/README.md)
- [Презентация RomaAI](docs/presentation/README.md)

## Лицензия

Исходный код и материалы этого учебного проекта распространяются для демонстрации курсовой работы. Файл [LICENSE](LICENSE) сохраняется в образе и репозитории как лицензионное уведомление для использованных компонентов.
