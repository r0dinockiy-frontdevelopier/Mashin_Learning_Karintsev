import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'

test('local setup does not reinstall Open WebUI when the package is already available', async () => {
  const source = await readFile(
    new URL('../src/renderer/src/lib/components/Setup/LocalInstall.svelte', import.meta.url),
    'utf8'
  )

  assert.match(source, /const packageInstalled = await window\.electronAPI\.getPackageStatus\(\)/)
  assert.match(source, /const ok = packageInstalled \|\| await window\.electronAPI\.installPackage\(\)/)
})

test('installed-package check does not invoke uv and its shared cache', async () => {
  const source = await readFile(
    new URL('../src/main/utils/index.ts', import.meta.url),
    'utf8'
  )

  assert.match(source, /from importlib\.metadata import version/)
  assert.doesNotMatch(source, /\['-m', 'uv', 'pip', 'show', packageName\]/)
})

test('Windows server launch uses the installed Open WebUI executable instead of uv run', async () => {
  const source = await readFile(
    new URL('../src/main/utils/index.ts', import.meta.url),
    'utf8'
  )

  assert.match(source, /path\.join\(getPythonInstallationDir\(\), 'Scripts', 'open-webui\.exe'\)/)
  assert.match(source, /process\.platform === 'win32'\s*\? \['serve', '--host', host\]/)
})

test('Open WebUI server uses a regular child process instead of a pseudo-terminal', async () => {
  const source = await readFile(
    new URL('../src/main/utils/index.ts', import.meta.url),
    'utf8'
  )

  assert.match(source, /serverProcess = spawn\(serverExecutable, commandArgs, \{/)
  assert.doesNotMatch(source, /pty\.spawn\(serverExecutable, commandArgs/)
})

test('local setup stops instead of claiming success when the backend cannot start', async () => {
  const source = await readFile(
    new URL('../src/renderer/src/lib/components/Setup/LocalInstall.svelte', import.meta.url),
    'utf8'
  )

  assert.match(source, /const started = await window\.electronAPI\.startServer\(\)/)
  assert.match(source, /if \(!started\) throw new Error\(/)
})

test('main process waits for the local server before reporting it as started', async () => {
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')

  assert.match(source, /const ready = await waitForUrl\(SERVER_URL(?:, \d+, \d+)?\)/)
  assert.match(source, /if \(!ready\) \{\s*await stopAllServers\(\)/s)
})

test('Electron reuses an already-running local Open WebUI server instead of spawning another one', async () => {
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')

  assert.match(
    source,
    /const existingServerUrl = `http:\/\/127\.0\.0\.1:\$\{CONFIG\?\.localServer\?\.port \?\? 8080\}`/
  )
  assert.match(source, /if \(await waitForUrl\(existingServerUrl, 1, 0\)\)/)
})

test('cold Open WebUI startup is allowed two minutes before it is treated as failed', async () => {
  const source = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')

  assert.match(source, /const ready = await waitForUrl\(SERVER_URL, 240, 500\)/)
})

test('desktop startup opens the installed local Open WebUI instead of waiting for a saved connection', async () => {
  const source = await readFile(
    new URL('../src/renderer/src/lib/components/Main/Connections.svelte', import.meta.url),
    'utf8'
  )

  assert.match(
    source,
    /getPackageVersion\('open-webui'\)\.then\(\(v: string \| null\) => \{\s*localInstalled = v !== null[\s\S]*?if \(localInstalled && !activeConnectionId\) connect\('local', \{ persistDefault: false \}\)/
  )
  assert.doesNotMatch(source, /getConfig\(\)\.then\(\(cfg: any\) => \{\s*if \(cfg\?\.defaultConnectionId/s)
})

test('automatic local startup does not write the desktop connection config', async () => {
  const source = await readFile(
    new URL('../src/renderer/src/lib/components/Main/Connections.svelte', import.meta.url),
    'utf8'
  )

  assert.match(
    source,
    /if \(localInstalled && !activeConnectionId\) connect\('local', \{ persistDefault: false \}\)/
  )
  assert.match(
    source,
    /const connect = \(id: string, \{ persistDefault = true \}: \{ persistDefault\?: boolean \} = \{\}\) => \{[\s\S]*?if \(persistDefault\) \{\s*window\.electronAPI\.setDefaultConnection\(id\)\.catch/
  )
})

test('browser fallback uses the same Windows Open WebUI executable as Electron', async () => {
  const source = await readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8')

  assert.match(source, /const OPEN_WEBUI_EXE = path\.join\(PY_DIR, 'Scripts', 'open-webui\.exe'\)/)
  assert.match(source, /const command = process\.platform === 'win32' \? OPEN_WEBUI_EXE : PY_EXE/)
  assert.match(source, /const args = process\.platform === 'win32'\s*\? \['serve', '--host', HOST, '--port', String\(PORT\)\]/s)
  assert.match(source, /const child = spawn\(command, args, \{ env, stdio: 'inherit' \}\)/)
})

test('development manages a local backend without opening a browser window', async () => {
  const devSource = await readFile(new URL('../scripts/dev.mjs', import.meta.url), 'utf8')
  const backendSource = await readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8')

  assert.match(devSource, /const backendScript = path\.join\(ROOT, 'scripts', 'backend\.mjs'\)/)
  assert.match(devSource, /WEBUI_OPEN_BROWSER: '0'/)
  assert.match(devSource, /await waitForBackend\(\)/)
  assert.match(backendSource, /if \(process\.env\.WEBUI_OPEN_BROWSER === '1'\) openBrowser\(/)
})

test('Open WebUI never opens the system browser unless it was explicitly requested', async () => {
  const backendSource = await readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8')
  const mainSource = await readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8')

  assert.match(backendSource, /process\.env\.WEBUI_OPEN_BROWSER === '1'/)
  assert.match(mainSource, /WEBUI_OPEN_BROWSER: '0'/)
})

test('the local desktop server disables the Open WebUI sign-in page', async () => {
  const backendSource = await readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8')
  const mainSource = await readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8')

  assert.match(backendSource, /WEBUI_AUTH: 'false'/)
  assert.match(mainSource, /WEBUI_AUTH: 'false'/)
})

test('the local desktop server uses the fixed Qwen RAG stack', async () => {
  const backendSource = await readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8')
  const mainSource = await readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8')

  for (const source of [backendSource, mainSource]) {
    assert.match(source, /VECTOR_DB: 'pgvector'/)
    assert.match(source, /RAG_EMBEDDING_ENGINE: 'ollama'/)
    assert.match(source, /RAG_EMBEDDING_MODEL: 'qwen3-embedding:4b'/)
    assert.match(source, /DEFAULT_MODELS: 'Qwen'/)
  }
})

test('the local desktop RAG uses pgvector settings compatible with qwen3-embedding:4b', async () => {
  const [backendSource, mainSource] = await Promise.all([
    readFile(new URL('../scripts/backend.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8')
  ])

  for (const source of [backendSource, mainSource]) {
    assert.match(source, /PGVECTOR_INITIALIZE_MAX_VECTOR_LENGTH: '2560'/)
    assert.match(source, /PGVECTOR_USE_HALFVEC: 'true'/)
    assert.match(source, /PGVECTOR_DB_URL/)
  }
})

test('development provisions the fixed Qwen knowledge base in the background', async () => {
  const [devSource, provisionSource] = await Promise.all([
    readFile(new URL('../scripts/dev.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../scripts/provision-rag.mjs', import.meta.url), 'utf8')
  ])

  assert.match(devSource, /const provisionRagScript = path\.join\(ROOT, 'scripts', 'provision-rag\.mjs'\)/)
  assert.match(devSource, /prepareKnowledge: provisionRag/)
  assert.match(provisionSource, /RomaWebUI: локальная база знаний/)
  assert.match(provisionSource, /QWEN_BASE_MODEL_ID = 'qwen2\.5:3b'/)
  assert.match(provisionSource, /qwen2\.5:3b/)
  assert.match(provisionSource, /meta: \{[\s\S]*knowledge/)
  assert.match(provisionSource, /knowledge\/\$\{encodeURIComponent\(knowledge\.id\)\}\/files/)
  assert.match(provisionSource, /function_calling: 'legacy'/)
  assert.match(provisionSource, /КНИТУ — Казанский национальный исследовательский технологический университет/)
  assert.match(provisionSource, /\/api\/v1\/configs\/models/)
  assert.match(provisionSource, /MODEL_ORDER_LIST: \[QWEN_MODEL_ID\]/)
})

test('the bundled local knowledge documents cover KNRTU, Kazan, and Udmurtia', async () => {
  const knowledgeRoot = new URL('../knowledge/', import.meta.url)
  const files = ['knrtu.md', 'kazan-landmarks.md', 'udmurtia.md']

  for (const file of files) {
    await access(new URL(file, knowledgeRoot))
  }

  const [knrtu, kazan, udmurtia] = await Promise.all(
    files.map((file) => readFile(new URL(file, knowledgeRoot), 'utf8'))
  )

  assert.match(knrtu, /КНИТУ/)
  assert.match(knrtu, /https:\/\/www\.ab\.knrtu\.ru\//)
  assert.match(kazan, /Казанский Кремль/)
  assert.match(kazan, /visit-tatarstan\.com/)
  assert.match(udmurtia, /Музей-усадьба Петра Чайковского/)
  assert.match(udmurtia, /visitudmurtia\.org/)
})

test('bundled Open WebUI startup removes inherited locale variables before connecting to PostgreSQL', async () => {
  const source = await readFile(new URL('../src/main/utils/index.ts', import.meta.url), 'utf8')

  assert.match(source, /delete base\['LANG'\]/)
  assert.match(source, /delete base\['LC_ALL'\]/)
  assert.match(source, /delete base\['LC_MESSAGES'\]/)
})

test('the desktop launcher starts the current RomaWebUI build instead of activating a stale Electron process', async () => {
  const [source, hostSource] = await Promise.all([
    readFile(new URL('../scripts/launch-romawebui.vbs', import.meta.url), 'utf8'),
    readFile(new URL('../scripts/launch-romawebui.ps1', import.meta.url), 'utf8')
  ])

  assert.match(source, /powershell\.exe/)
  assert.match(source, /-WindowStyle Hidden/)
  assert.match(source, /launch-romawebui\.ps1/)
  assert.match(source, /shell\.Run .*?, 0, False/)
  assert.doesNotMatch(source, /AppActivate/)
  assert.doesNotMatch(source, /Win32_Process WHERE Name = 'electron\.exe'/)
  assert.match(hostSource, /dev\.mjs/)
  assert.match(hostSource, /Start-Process -FilePath \$nodePath/)
})
