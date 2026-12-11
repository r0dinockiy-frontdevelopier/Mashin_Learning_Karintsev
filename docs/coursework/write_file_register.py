"""Generate the exhaustive file register from the read-only Git audit."""
import json
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DESCRIPTIONS = {
    'docs/labs/README.md': 'Назначение и воспроизведение общего отчета четырех лабораторных работ.',
    'docs/labs/report.md': 'Раздельные лабораторные по Open WebUI, RAG, голосу, фото и синхронизации губ.',
    'src/renderer/src/lib/roma/pet-results.ts': 'Группы решений с ручными статусами, поиск и ограничение таблицы двадцатью строками на странице.',
    'scripts/pet_matching/generate_marketplaces.py': 'Независимый генератор синтетических каталогов Ozon/WB и отдельного эталона; модель не загружается.',
    'scripts/pet_matching/evaluate_marketplaces.py': 'Оценка неизмененной модели на новых каталогах; метрики решений, пар и полноты кандидатов.',
    'scripts/pet_matching/assets/marketplaces/README.md': 'Происхождение данных, состав, импорт в RomaAI, измеренные результаты и воспроизведение.',
    'scripts/pet_matching/assets/marketplaces/ozon-synthetic.csv': '240 синтетических карточек Ozon, совместимых с импортом каталога A.',
    'scripts/pet_matching/assets/marketplaces/wb-synthetic.csv': '256 синтетических карточек WB, включая 16 дополнительных продавцов.',
    'scripts/pet_matching/assets/marketplaces/ground-truth.json': '288 канонических идентичностей и все допустимые соответствия; исключены из признаков.',
    'scripts/pet_matching/assets/marketplaces/manifest.json': 'Seed, состав и SHA-256 входных файлов независимого набора.',
    'scripts/pet_matching/assets/marketplaces/evaluation.json': 'Результаты 240 × 256, 1280 пар, групп и диагностики поиска; хеш неизмененной модели.',
    'scripts/pet_matching/assets/marketplaces/matching-results.csv': 'Экспорт 240 решений производственного ядра на новых каталогах.',
    'scripts/pet_matching/assets/marketplaces/row-evaluation.json': 'Построчное сравнение решений и кандидатов с отдельным эталоном.',
    '.gitignore': 'Исключены локальные временные данные, результаты подготовки и Python-кэш.',
    'README.md': 'Добавлены запуск локального приложения и сведения о доработанной оболочке.',
    'dev.cmd': 'Добавлен ручной запуск двойным щелчком с диагностикой и удалением ELECTRON_RUN_AS_NODE.',
    'electron-builder.yml': 'Название RomaWebUI и исполняемый файл roma-webui; распаковка scripts и ресурсов; исключение .roma-local.',
    'electron.vite.config.ts': 'Привязка сервера к IPv4; сборка дополнительных preload и HTML-точек зрения и голоса.',
    'package.json': 'Команды dev, dev:vite и backend; уточнены зависимости и принудительная версия esrap.',
    'package-lock.json': 'Зафиксирован измененный граф прямых и транзитивных зависимостей Node.js.',
    'resources/roma-webui-logo.png': 'Добавлен логотип RomaAI для окна, значка и системного трея.',
    'scripts/backend.mjs': 'Самостоятельный запуск установленного Open WebUI; окружение RAG, проверка Docker и работа без автозапуска браузера.',
    'scripts/dev.mjs': 'Запуск текущей оболочки; окно до подготовки служб; управление дочерними процессами и повторное открытие.',
    'scripts/desktop-startup.mjs': 'Фоновая последовательность подготовки; именованный канал восстановления существующего окна.',
    'scripts/docker-startup.mjs': 'Проверка локальных портов и Engine; запуск только существующих подходящих контейнеров.',
    'scripts/launch-romawebui.ps1': 'Скрытый запуск Node.js из папки проекта; отдельные журналы каждого запуска и сообщение об ошибке.',
    'scripts/launch-romawebui.vbs': 'Переход от ярлыка к PowerShell без окна консоли и без открытия браузера.',
    'scripts/local-service.mjs': 'Общий запуск локального сервиса, проверка порта и ожидание /health.',
    'scripts/provision-rag.mjs': 'Настройка Qwen и коллекции знаний; контроль индексации и осторожная миграция эмбеддингов.',
    'scripts/piper-tts.py': 'Русский Piper формирует WAV в файл или stdout; ошибки отделены от аудиобайтов.',
    'scripts/piper-tts-server.mjs': 'Совместимый локальный HTTP-сервис озвучки встроенного чата на порту 8091.',
    'scripts/f5-tts-bootstrap.py': 'Создание отдельного f5-python и установка F5-TTS с библиотеками звука и HTTP.',
    'scripts/f5-tts-service.py': 'Локальные образцы, выбор голоса, отложенная загрузка движка, SoundFile, тайм-аут и CPU-повтор.',
    'scripts/yolo-bootstrap.py': 'Отдельное окружение vision-python, установка PyTorch и Ultralytics.',
    'scripts/yolo-service.py': 'Проверка изображения, YOLO11n, рамки и классы объектов; повтор на CPU после ошибки CUDA.',
    'scripts/wav2lip-bootstrap.py': 'Клонирование Wav2Lip, установка окружения, получение и проверка весов, совместимость зависимостей.',
    'scripts/wav2lip-service.py': 'Портрет и WAV преобразуются в MP4; EXIF, предел размера, FFmpeg, Numba-кэш и завершение дерева процессов.',
    'src/main/index.ts': 'IPC для голоса, фото, видео и товаров; управление службами, входными файлами, окнами и каналом активации.',
    'src/main/utils/index.ts': 'Обычный дочерний сервер вместо PTY; установленный exe, окружение RAG, проверка готовности и завершение процессов.',
    'src/main/roma-voice.ts': 'Независимый локальный сеанс Voice, проверка истории реплик и запрос ответа Qwen.',
    'src/main/pet-matching.ts': 'Запросы Python-worker через JSON; тайм-аут, модель, импорт, расчет и CSV-выгрузка.',
    'src/preload/index.ts': 'Ограниченные методы electronAPI для рабочих вкладок, образцов, записи и товаров.',
    'src/preload/content-preload.ts': 'Брендинг, закрепленная модель, перехват фото и голоса во встроенном чате, локальная озвучка.',
    'src/preload/vision-preload.ts': 'Узкий IPC-интерфейс вспомогательного окна зрения.',
    'src/preload/voice-studio-preload.ts': 'Методы подготовки, сохранения, выбора и удаления образцов голоса.',
    'src/renderer/src/lib/components/Main.svelte': 'Оболочка RomaAI и переключение рабочих экранов с сохранением смонтированного чата.',
    'src/renderer/src/lib/components/Main/Connections.svelte': 'Автоматическое локальное подключение без обязательного выбора сервера при старте.',
    'src/renderer/src/lib/components/Main/Connections/Content.svelte': 'Размер встроенного чата, обмен сеансом и поддержка общего каркаса вкладок.',
    'src/renderer/src/lib/components/RomaShell.svelte': 'Боковая навигация по макету, логотип, активный пункт и Settings.',
    'src/renderer/src/lib/components/RomaVoiceWorkspace.svelte': 'Разговорный цикл без текста на экране, круг уровня звука, запись образца и воспроизведение.',
    'src/renderer/src/lib/components/RomaFotoWorkspace.svelte': 'Загрузка фото, native IPC, аннотированное изображение и количество объектов.',
    'src/renderer/src/lib/components/RomaVideoWorkspace.svelte': 'Портрет, текст, подготовка движка, создание, просмотр и сохранение MP4.',
    'src/renderer/src/lib/components/RomaProductsWorkspace.svelte': 'Два каталога, учебный пример, поиск, фильтры, альтернативы, ручные решения и экспорт.',
    'src/renderer/src/lib/components/Setup/LocalInstall.svelte': 'Проверка установленного пакета и остановка сценария при неудачном запуске сервера.',
    'src/renderer/src/lib/browser-first.mjs': 'Определение локального встроенного подключения и параметров полноэкранного размещения чата.',
    'src/renderer/src/lib/roma/workspaces.ts': 'Типы рабочих областей и текущие пункты навигации, включая products.',
    'src/renderer/src/lib/roma/voice-turn-bridge.ts': 'Промежуточный мост Voice к полю текстового чата удален; заменен прямым локальным голосовым API.',
    'src/renderer/src/lib/i18n/locales/en-US/translation.json': 'Пользовательские обозначения оболочки заменены на RomaWebUI в соответствующих строках.',
    'src/renderer/src/Vision.svelte': 'Вспомогательный экран установки YOLO, загрузки фото и визуализации детекций.',
    'src/renderer/src/VoiceStudio.svelte': 'Вспомогательный экран Piper и F5-TTS, образцов и локального выбора голоса.',
    'src/renderer/src/assets/roma-webui-logo.png': 'Добавлена копия логотипа для импорта в renderer.',
    'src/renderer/src/vision-main.ts': 'Точка монтирования вспомогательного компонента Vision.',
    'src/renderer/src/voice-studio-main.ts': 'Точка монтирования компонента VoiceStudio.',
    'src/renderer/index.html': 'Заголовок RomaWebUI и разрешенные локальные Blob-ресурсы в политике содержимого.',
    'src/renderer/spotlight.html': 'Изменен заголовок вспомогательного поиска.',
    'src/renderer/voice-input.html': 'Изменен заголовок вспомогательного голосового ввода.',
    'src/renderer/vision.html': 'HTML-точка входа вспомогательного окна зрения.',
    'src/renderer/voice-studio.html': 'HTML-точка входа вспомогательного голосового окна.',
    'src/shared/pet-matching.ts': 'Общие типы товара, каталога, кандидата, результата и ручного решения.',
    'knowledge/knrtu.md': 'Справочные сведения о КНИТУ и ссылки на первичные источники.',
    'knowledge/kazan-landmarks.md': 'Справочные материалы о достопримечательностях Казани.',
    'knowledge/udmurtia.md': 'Справочные материалы об Удмуртии и ее объектах.',
    'scripts/pet_matching/__init__.py': 'Обозначен Python-пакет предметного модуля.',
    'scripts/pet_matching/core.py': 'Импорт CSV/XLSX, нормализация, GTIN и фасовки, 26 признаков, кандидаты, решения и CSV.',
    'scripts/pet_matching/train.py': 'Генерация синтетических семейств, независимое разбиение, обучение и подбор порога.',
    'scripts/pet_matching/evaluate.py': 'Независимая оценка сохраненной модели и полного каталожного сценария.',
    'scripts/pet_matching/worker.py': 'Один JSON-запрос через stdin и один JSON-ответ через stdout без HTTP-сервера.',
    'scripts/pet_matching/requirements.txt': 'Границы версий scikit-learn и openpyxl для модуля.',
    'scripts/pet_matching/README.md': 'Формат каталогов, запуск учебного примера, обучение и ограничения метода.',
    'scripts/pet_matching/assets/model.json': 'Словарь TF-IDF, IDF, коэффициенты и метаданные обученного классификатора.',
    'scripts/pet_matching/assets/training-corpus.jsonl': '432 синтетические карточки с эталонными ID товаров и семейств.',
    'scripts/pet_matching/assets/evaluation.json': 'Состав разбиения, метрики классификации и текстовый baseline.',
    'scripts/pet_matching/assets/catalog-evaluation.json': 'Оценка полного поиска в двух отложенных каталогах.',
    'scripts/pet_matching/assets/catalog-a.csv': '13 исходных товаров учебного примера.',
    'scripts/pet_matching/assets/catalog-b.csv': '12 предложений каталога для поиска соответствий.',
    'scripts/pet_matching/assets/demo-truth.json': 'Эталонные соответствия и ожидаемые сложные случаи учебного примера.',
    'docs/assets/products-workspace.png': 'Снимок рабочего пространства RomaAI с импортом каталогов и результатами сопоставления.',
    'docs/assets/repository-qr.png': 'Проверенный QR-код со ссылкой на опубликованный репозиторий проекта.',
    'docs/presentation/slides.mjs': 'Редактируемый исходник пяти слайдов презентации RomaAI и заметок докладчика.',
    'docs/presentation/RomaAI-project.pptx': 'Итоговая презентация курсового проекта: назначение, архитектура, эксперимент и состав репозитория.',
    'docs/presentation/README.md': 'Описание пяти слайдов, источников, сборки и проверки QR-кода презентации.',
    'docs/upstream/README.open-webui-desktop.md': 'Сохраненная копия исходного upstream README Open WebUI Desktop для атрибуции и сравнения.',
}
TESTS = {
    'pet-results-view': 'Поиск по обоим каталогам, группы ручных решений и страницы на 240 товарах.',
    'test_marketplace_data': 'Пять проверок воспроизводимости, разметки, импорта, уникальности идентичностей и знаменателей метрик.',
    'branding': 'Бренд, логотип, фиксированная модель и локальное оформление чата.',
    'browser-first-ui': 'Размещение встроенного чата и свойства локальной темы.',
    'desktop-startup': 'Окно до готовности служб, изоляция ошибок, отмена и реальное восстановление через канал.',
    'docker-startup': 'Службы уже доступны, холодный Engine, нужные контейнеры и отсутствующая база.',
    'f5-service': 'Образцы, WAV, готовность и отложенный запуск.',
    'local-install': 'Установка пакета, запуск Windows-сервера, локальный режим, RAG и ярлык.',
    'local-services': 'Адрес обратной связи, ленивый старт и завершение собственных служб.',
    'pet-matching-worker': 'Настоящий Python-worker: пример, расчет, экспорт и ошибка транспорта.',
    'rag-embedding-migration': 'Миграция индекса и сохранение старой коллекции.',
    'roma-foto-workspace': 'Загрузка изображения, native IPC и отображение результата YOLO.',
    'roma-local-voice': 'История Voice и локальный Qwen.',
    'roma-shell': 'Контракты навигации и сохранение чата при переключении вкладок.',
    'roma-video-workspace': 'Сценарий портрета, текста и MP4 во вкладке Video.',
    'roma-voice-workspace': 'Голосовой цикл, кодеки, запись и локальная сессия Voice.',
    'test_pet_matching': '13 поведенческих проверок импорта, признаков, решений и экспорта на Python.',
    'vision-ui': 'Перехват фото во встроенном чате и обход текстовой модели.',
    'voice-studio': 'Образцы, выбор F5-TTS, MIME-тип и локальный мост настроек голоса.',
    'voice': 'Piper, русский Whisper, запись до паузы и отправка реплик.',
    'wav2lip-service': 'Локальный запуск, входные ограничения, портрет и временные каталоги.',
    'windows-launcher': 'Настоящий PowerShell-запуск из пути с пробелами и разделенные журналы.',
    'yolo-service': 'API детекции, CUDA-повтор на CPU и отдельное Python-окружение.',
}
TOPICS = {
    'pet-product-matching-ui': 'темного табличного интерфейса вкладки сопоставления зоотоваров',
    'marketplace-data': 'независимых синтетических каталогов Ozon/WB и дополнительного эксперимента',
    'browser-first-desktop': 'размещения локального чата в настольном окне',
    'local-piper-tts': 'перехода от Windows SAPI к Piper',
    'local-voice-conversation': 'автоматического голосового диалога',
    'roma-rag': 'локальной базы знаний и закрепленной модели',
    'yolo-f5-local-services': 'локальных YOLO и F5-TTS',
    'chat-native-vision-voice': 'фото и голоса внутри чата',
    'romaai-separate-workspaces': 'отдельных рабочих экранов RomaAI',
    'video-lipsync': 'вкладки Video и синхронизации губ',
    'voice-sample-recording': 'записи личного голосового образца',
    'pet-product-matching': 'модели сопоставления зоотоваров',
}
COURSE = {
    'front_matter.py':'Редактируемые бланки задания и листа нормоконтролера по образцу; поля дат и подписей остаются пустыми.',
    'marketplace-experiment.md':'Новый эксперимент 09.12.2026 на синтетических Ozon/WB, результаты и ограничения переноса модели.',
    'README.md':'Порядок сборки, обновления полей и проверки документа.',
    'build_coursework.py':'Сборка DOCX по исходному шаблону с сохранением неизменяемых частей OOXML.',
    'verify_coursework.py':'Перенос обновленных полей, проверка сохранности шаблона и визуализация PDF.',
    'audit_project.py':'Чтение истории Git и полный перечень измененных файлов без изменения репозитория.',
    'write_file_register.py':'Формирование данного реестра по результату аудита.',
    'pet-product-matching.md':'Основной текст работы, теория, эксперимент и включаемые главы.',
    'development-history.md':'Развертывание Docker, исходный репозиторий и все этапы развития приложения.',
    'development-appendices.md':'Команды развертывания, контроль и воспроизводимые диагностические действия.',
    'file-register.md':'Сформированный полный реестр добавленных, измененных и удаленных файлов.',
    'git-history.md':'Календарные этапы, подтвержденные коммитами и reflog.',
    'products-ui.png':'Снимок реально работающего учебного примера.',
    'system-architecture.png':'Схема текущих компонентов и их взаимодействия.',
}


def description(name):
    if name in DESCRIPTIONS: return DESCRIPTIONS[name]
    file = Path(name).name
    if name.startswith('tests/'):
        key = file.removesuffix('.test.mjs').removesuffix('.py')
        return TESTS[key]
    if name.startswith('docs/superpowers/'):
        topic = next(value for key,value in TOPICS.items() if key in file)
        return ('План реализации ' if '/plans/' in name else 'Спецификация ') + topic + '.'
    if name.startswith('docs/coursework/'):
        return COURSE[file]
    raise ValueError('Missing explanation: '+name)


def group(name):
    if name.startswith('scripts/pet_matching/'): return 'Модуль сопоставления scripts/pet_matching'
    if name.startswith('scripts/'): return 'Запуск и локальные службы scripts'
    if name.startswith('src/main/'): return 'Главный процесс src/main'
    if name.startswith('src/preload/'): return 'Мосты процессов src/preload'
    if name.startswith('src/renderer/'): return 'Пользовательский интерфейс src/renderer'
    if name.startswith('src/shared/'): return 'Общие структуры src/shared'
    if name.startswith('tests/'): return 'Автоматические проверки tests'
    if name.startswith('knowledge/'): return 'Справочные материалы knowledge'
    if name.startswith('docs/superpowers/'): return 'Проектные решения docs/superpowers'
    if name.startswith('docs/coursework/'): return 'Материалы курсовой docs/coursework'
    if name.startswith('docs/assets/'): return 'Иллюстрации и QR-код docs/assets'
    if name.startswith('docs/presentation/'): return 'Презентация docs/presentation'
    if name.startswith('docs/upstream/'): return 'Upstream-материалы docs/upstream'
    return 'Корневые настройки и ресурсы'


def main():
    audit = json.loads((ROOT/'.roma-local/coursework/project-audit.json').read_text(encoding='utf-8'))
    groups = {}
    for entry in audit['files']:
        groups.setdefault(group(entry['path']),[]).append(entry)
    audit_date = audit.get('date', date.today().isoformat())
    text = ['# ПРИЛОЖЕНИЕ В РЕЕСТР ИЗМЕНЕНИЙ ФАЙЛОВ','',
            f"Реестр охватывает {len(audit['files'])} файлов относительно исходного коммита 0931b46; аудит выполнен {audit_date}. Учтены также новые незакоммиченные файлы. Обозначения: А — добавлен, М — изменен, У — удален. Файл voice-turn-bridge.ts включен отдельно как промежуточное решение, добавленное после клонирования и впоследствии удаленное. Пути в строках указаны полностью, кроме повторяющегося префикса, заданного заголовком группы.", '',
            'Перечень описывает назначение изменений по каждому файлу. Для исходных файлов, существовавших в Git, точный построчный diff получается командой git diff 0931b46 -- <путь>. Новые незакоммиченные файлы просматриваются целиком; обычный git diff без включения таких файлов их не показывает. Сборочные каталоги node_modules, out, локальные модели, данные пользователя и временные журналы не являются собственными исходными изменениями и в реестр не включаются. Исходный DOCX является входным шаблоном, итоговый DOCX — результатом работы.','']
    prefix_map = {'scripts/':'scripts/', 'src/renderer/':'src/renderer/', 'src/main/':'src/main/', 'src/preload/':'src/preload/',
                  'src/shared/':'src/shared/', 'scripts/pet_matching/':'scripts/pet_matching/', 'knowledge/':'knowledge/',
                  'tests/':'tests/', 'docs/superpowers/':'docs/superpowers/', 'docs/coursework/':'docs/coursework/',
                  'docs/assets/':'docs/assets/', 'docs/presentation/':'docs/presentation/', 'docs/upstream/':'docs/upstream/'}
    for number,(title,entries) in enumerate(groups.items(),1):
        text += [f'## В.{number} {title}', '', '| Файл и статус | Содержание изменения |', '| --- | --- |']
        for entry in entries:
            name = entry['path']
            prefixes = [prefix for prefix in prefix_map if name.startswith(prefix)]
            short = name[len(max(prefixes,key=len)):] if prefixes else name
            status = {'A':'А','M':'М','D':'У'}[entry['status']]
            text.append(f"| {status} {short} | {description(name)} |")
        text += ['', f'Таблица 20 — Изменения в группе {title}', '']
    (ROOT/'docs/coursework/file-register.md').write_text('\n'.join(text),encoding='utf-8')
    rows = ['# ПРИЛОЖЕНИЕ Д ИСТОРИЯ ЭТАПОВ В GIT','',
            f"Reflog фиксирует клонирование исходного Open WebUI Desktop 17.09.2026 на коммите 0931b46. В таблице показаны все {len(audit['commits'])} последующих локальных коммитов, обнаруженных на дату аудита {audit_date}. Даты взяты из Git; дата создания плана не подменяет дату фактического коммита. Более поздние доработки и материалы, отсутствующие в истории коммитов, находятся в рабочей папке и отмечаются как незакоммиченные в аудите.",'',
            '| Дата и коммит | Содержание этапа |','| --- | --- |']
    meanings = ['Первичная фиксация адаптированной оболочки, RAG, локального голоса, зрения и сценариев запуска.',
                'Контракты рабочих областей RomaAI.', 'Общий каркас и боковая навигация RomaAI.',
                'Вкладка Foto внутри основного окна.', 'Самостоятельный экран Voice.',
                'Проверки интеграции рабочих областей.', 'Уточнение локального голосового цикла.',
                'Исправление локальных служб голоса и зрения.', 'Освобождение служб, запущенных приложением.',
                'Использование локального сеанса для распознавания.', 'Запись личного голосового образца.',
                'Вкладка Video, установка и локальный Wav2Lip.', 'Исправление обработки аудио во вкладке Voice.']
    def commit_meaning(index, commit):
        if index < len(meanings):
            return meanings[index]
        if commit['subject'].strip().lower() == 'inicialization':
            return 'Фиксация публикационных материалов, презентации и итоговой документации проекта.'
        return f"Последующий этап разработки: {commit['subject'].rstrip('.')}."

    for index, commit in enumerate(audit['commits']):
        meaning = commit_meaning(index, commit)
        rows.append(f"| {commit['date']} {commit['sha']} | {meaning} Сообщение: {commit['subject']}. |")
    rows += ['', 'Таблица 30 — Подтвержденные этапы локальной истории', '',
             f"В рабочие изменения после HEAD 5390724 входят прямой локальный путь Voice, корректировки WAV и временных каталогов, уточнение F5-TTS и Wav2Lip, перенос индекса RAG, вкладка сопоставления товаров и исправления запуска ярлыка. Запускатель проверен 19.11.2026. Синтетические каталоги Ozon/WB и новый эксперимент добавлены 09.12.2026; исторические результаты медиафункций этой датой не переоцениваются.", '',
             'Коммиты с сообщением Inicialization сохранены с исходным написанием. При подготовке данного документа история не переписывалась и новый коммит не создавался. Приложение В объединяет изменения, сохраненные в коммитах, с текущими файлами; поэтому оно полнее списка git log.','']
    (ROOT/'docs/coursework/git-history.md').write_text('\n'.join(rows),encoding='utf-8')
    print(json.dumps({'registeredFiles':len(audit['files']),'groups':len(groups),'commits':len(audit['commits'])}))


if __name__ == '__main__': main()
