# ПРИЛОЖЕНИЕ Г КОМАНДЫ РАЗВЕРТЫВАНИЯ И КОНТРОЛЯ

## Г.1 Проверка и запуск контейнеров

Ниже приведена последовательность для Windows PowerShell. Команды предназначены для воспроизведения состояния и диагностики. Первоначальная история каждой команды создания контейнеров не сохранилась; имена образов, томов и порты подтверждены docker inspect от 19.11.2026. На компьютере с уже существующими контейнерами выполняется их запуск, а не повторное создание.

```text
docker desktop start --detach
docker version
docker ps -a
docker start openwebui-postgres ollama
docker port openwebui-postgres
docker port ollama
docker inspect --format '{{json .Mounts}}' openwebui-postgres
docker inspect --format '{{json .Mounts}}' ollama
```

Ожидается отображение опубликованных портов 55432 для PostgreSQL и 11434 для Ollama. Имена томов текущего окружения — postgres_postgres_data и ollama-data. Версия клиента и Engine, зафиксированная при контроле, — 29.9.2. Имена пользователей и базы следует брать из своей конфигурации; вывод docker inspect без ограничения полей может содержать переменные окружения, поэтому в отчете сохранены только необходимые параметры.

Для новой установки без этих контейнеров возможен следующий пример создания. Он не является командой изменения действующей базы. Значения ROMA_DB_USER, ROMA_DB_NAME и пароль выбираются при первичной настройке, а затем согласуются со строкой PGVECTOR_DB_URL. Публикация порта в примере ограничена адресом 127.0.0.1.

```text
$env:ROMA_DB_USER = 'roma'
$env:ROMA_DB_NAME = 'roma_vectors'
$env:ROMA_DB_PASSWORD = Read-Host 'Пароль новой базы'
docker volume create postgres_postgres_data
docker volume create ollama-data
```

Создание контейнера PostgreSQL с постоянным томом:

```text
docker run -d --name openwebui-postgres --restart unless-stopped `
  -p 127.0.0.1:55432:5432 `
  -e "POSTGRES_USER=$env:ROMA_DB_USER" `
  -e "POSTGRES_DB=$env:ROMA_DB_NAME" `
  -e "POSTGRES_PASSWORD=$env:ROMA_DB_PASSWORD" `
  -v postgres_postgres_data:/var/lib/postgresql/data `
  pgvector/pgvector:pg16
```

Создание контейнера сервера моделей:

```text
docker run -d --name ollama --restart unless-stopped `
  -p 127.0.0.1:11434:11434 `
  -v ollama-data:/root/.ollama ollama/ollama:latest
```

Расширение проверяется после готовности PostgreSQL. Команды используют учетные данные новой установки из примера. Они не определяют автоматически параметры ранее существовавшей базы.

```text
docker exec openwebui-postgres psql -U "$env:ROMA_DB_USER" `
  -d "$env:ROMA_DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS vector;"
docker exec openwebui-postgres psql -U "$env:ROMA_DB_USER" `
  -d "$env:ROMA_DB_NAME" -c "SELECT extname, extversion FROM pg_extension;"
```

## Г.2 Получение кода и подготовка приложения

Для новой рабочей папки используется следующий порядок. Текущая папка уже содержит Git-историю, поэтому повторное клонирование в нее не выполняется.

```text
git clone https://github.com/open-webui/desktop.git open-webui-desktop
cd open-webui-desktop
git remote -v
git status
npm ci
```

Клонирование указанного адреса дает исходную оболочку Open WebUI Desktop. Для воспроизведения именно RomaAI нужны также перечисленные в приложении В локальные добавления и изменения. Они не появятся при одном клонировании origin, так как origin сохранен как адрес исходного проекта, а доработки этой работы туда не публиковались.

Текущий Python сервера расположен в %APPDATA%/open-webui/python/python.exe. При первоначальной установке оболочка использует свои процедуры подготовки Python и пакета open-webui. Для проверки существующего окружения достаточно запросить установленные версии; переустанавливать пакет при каждом открытии приложения не требуется.

```text
& "$env:APPDATA\open-webui\python\python.exe" --version
& "$env:APPDATA\open-webui\python\python.exe" -m pip show open-webui
node --version
npm --version
```

В config.json приложения задаются настройки существующей основной базы, pgvector и адрес Ollama. Схема ниже поясняет назначение полей и не содержит действующих учетных данных. В текущем окружении основная база доступна на 5432, а векторная — на 55432. При новом развертывании адреса следует согласовать с реально подготовленными базами.

```text
{
  "envVars": {
    "DATABASE_URL": "postgresql://<user>:<password>@127.0.0.1:5432/<db>",
    "PGVECTOR_DB_URL": "postgresql://<user>:<password>@127.0.0.1:55432/<db>",
    "OLLAMA_BASE_URL": "http://127.0.0.1:11434"
  }
}
```

## Г.3 Подготовка готовых моделей и справочных материалов

Модели Ollama хранятся в постоянном томе. Их первичное получение выполняется отдельно от обычного запуска; объем загрузки зависит от выбранных весов.

```text
docker exec ollama ollama pull qwen2.5:3b
docker exec ollama ollama pull qwen3-embedding:4b
docker exec ollama ollama list
npm run backend
```

После готовности сервера подготовка встроенной базы знаний может быть выполнена из другого окна PowerShell. Скрипт использует файлы knowledge и локальный API, а не редактирование пользовательских чатов в базе вручную. При обычном запуске через ярлык этот этап запускается автоматически в фоне.

```text
node scripts/provision-rag.mjs
Invoke-RestMethod http://127.0.0.1:8080/health
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

## Г.4 Отдельные окружения фото голоса и видео

При необходимости среды подготавливаются предусмотренными сценариями. В обычном интерфейсе соответствующие действия доступны в рабочих вкладках. Первичная установка может загружать библиотеки и готовые веса; это не обучение собственных нейросетей.

```text
& "$env:APPDATA\open-webui\python\python.exe" scripts/yolo-bootstrap.py
& "$env:APPDATA\open-webui\python\python.exe" scripts/f5-tts-bootstrap.py
& "$env:APPDATA\open-webui\python\python.exe" scripts/wav2lip-bootstrap.py
```

У YOLO и F5-TTS предусмотрен параметр --cpu для установки без выбора CUDA-сборки в сценарии. Для Wav2Lip подготовка сама клонирует дополнительный репозиторий и получает веса. Установочные действия не включены в каждое открытие приложения: YOLO, F5-TTS и Video поднимаются при обращении к своей функции.

Для проверки реально загруженной модели Ollama можно использовать ollama ps. Наличие установленного драйвера NVIDIA или занятой видеопамяти не заменяет проверку процесса и параметров контейнера.

```text
docker exec ollama ollama ps
docker inspect --format '{{json .HostConfig.DeviceRequests}}' ollama
```

В зафиксированном состоянии второй запрос вернул null. Пример первичного создания ollama в разделе Г.1 также не содержит запроса GPU; он воспроизводит CPU-конфигурацию, а не обещает ускорение NVIDIA. Изменение способа предоставления GPU является отдельной настройкой окружения и не выполнялось при оформлении этой версии работы.

## Г.5 Проверки исходного кода и модели товаров

Команды ниже проверяют общую оболочку и отдельный классификатор. Изменение библиотек или исходного кода требует повторной проверки. Число тестов в отчете относится к сохраненному состоянию проекта на 19.11.2026.

```text
npm run typecheck
node --test tests/*.test.mjs
& "$env:APPDATA\open-webui\python\python.exe" `
  -m unittest discover -s tests -p test_pet_matching.py
& "$env:APPDATA\open-webui\python\python.exe" `
  scripts/pet_matching/evaluate.py
npm run build
```

Файл evaluation.json относится к обучению, выполненному 18.11.2026. Модель товаров запускается на CPU и использует собственный набор признаков; ее проверка не зависит от готовности Docker или голосового сеанса. Обучение и создание корпуса выполняются командой из приложения Б и перезаписывают соответствующие учебные артефакты.

## Г.6 Обычный запуск и чтение журналов

После подготовки приложения пользователь открывает ярлык RomaWebUI на рабочем столе. Он использует scripts/launch-romawebui.vbs. Для диагностики разработчик может запустить npm run dev, однако ввод команд пользователем для обычной работы не требуется. В текущем варианте ярлык запускает сборку исходников через electron-vite; самостоятельный установочный пакет NSIS отдельно не испытывался в рамках проверки ярлыка.

Журналы каждого запуска находятся в .roma-local/launcher. latest.json содержит пути двух последних потоков. Их просмотр выполняется следующими командами, без вывода полного config.json с учетными данными.

```text
$launchLogs = Get-Content .roma-local/launcher/latest.json -Raw | ConvertFrom-Json
Get-Content -LiteralPath $launchLogs.stdout -Tail 40
Get-Content -LiteralPath $launchLogs.stderr -Tail 40
```

При проверке закрывается окно приложения в трей, затем снова открывается ярлык. Число основных процессов Electron не должно увеличиваться. При холодном запуске с остановленными контейнерами нужно дождаться отдельной готовности чата: окно показывается раньше завершения подготовки сервера.

{{INCLUDE:git-history.md}}

# ПРИЛОЖЕНИЕ Е ИЗМЕНЕНИЯ АЛГОРИТМОВ ЗАПУСКА

## Е.1 Изменение порядка подготовки

Первоначальная зависимость «Piper → сервер → YOLO → RAG → окно» заменена зависимостью, в которой окно запускается первым. Ниже приведен фрагмент текущего вызова startDesktop в dev.mjs.

```text
const { child } = startDesktop({
  openWindow: () => isJsEntry
    ? spawn(process.execPath, [evBin, ...devArgs],
      { cwd: ROOT, env: electronEnv, stdio: 'inherit', windowsHide: true })
    : spawn(evBin, devArgs,
      { cwd: ROOT, env: electronEnv, stdio: 'inherit', windowsHide: true }),
  prepareBackend: async () => { await waitForBackend(); backendUp = true },
  prepareSpeech: startTts,
  prepareKnowledge: provisionRag,
  onError: (name, error) => console.warn(name, error.message),
  signal: startupController.signal
})
```

Реализация startDesktop сначала вызывает openWindow, а затем создает фоновые задачи. Подготовка знаний начинается после prepareBackend. При отмене проверяется AbortSignal, поэтому закрытие приложения не должно запускать отложенную индексацию.

## Е.2 Изменение связи Voice с текстовым чатом

Ранняя реализация пыталась найти поле ввода Chat, поместить распознанную строку и имитировать отправку. Это создавало зависимость от структуры страницы и состояния сеанса. В текущем варианте voice:transcribe-local возвращает распознанный текст своему голосовому экрану, а voice:reply-local передает историю в requestLocalVoiceReply. Последняя функция проверяет очередность ролей, длину реплик и локальный адрес, получает служебный сеанс и выполняет запрос модели Qwen.

```text
ipcMain.handle('voice:reply-local', (_event, messages: unknown) =>
  requestLocalVoiceReply(resolveConnectionUrl(buildLocalConnection()), messages)
)
```

Эта замена объясняет удаление voice-turn-bridge.ts и добавление src/main/roma-voice.ts. Пользовательский экран остался разговорным: внутренний текст не выводится как история сообщений во вкладке Voice.

## Е.3 Разделение готовой языковой модели и обученного классификатора

Путь обычного текста проходит через Open WebUI и Qwen. Путь каталога проходит через PetMatchingClient, worker.py и core.py. Для товаров загрузка параметров model.json, вычисление 26 признаков, ограничения идентичности и принятие решения выполняются независимо от языкового генератора. Такое разделение позволяет проверять предметную модель по эталонным парам и не выдавать настройку системного промпта за обучение весов Qwen.

Фактическая политика решения учитывает порог 0,84, отсутствие известных противоречий, достаточность атрибутов и разницу не менее 0,08 между лучшими конкурирующими кандидатами. Нижний порог 0,35 используется для направления на ручную проверку. Поэтому оценка классификатора и окончательный статус строки являются разными результатами; обе части представлены в экспериментах главы 5.
