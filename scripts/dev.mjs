#!/usr/bin/env node
/**
 * scripts/dev.mjs — запуск приложения в режиме разработки с понятной диагностикой.
 *
 * Зачем нужен отдельный wrapper вместо простого `electron-vite dev`:
 *
 *  1. Гарантированно убирает ELECTRON_RUN_AS_NODE из окружения. Если эта
 *     переменная есть, electron.exe работает как обычный Node.js и приложение
 *     падает с невнятной ошибкой "Cannot read properties of undefined".
 *     `delete` в Node.js действительно удаляет переменную из окружения
 *     дочерних процессов, в отличие от установки в пустую строку.
 *
 *  2. electron-vite запускает electron.exe отдельным процессом и не сообщает,
 *     если тот упал. В итоге пользователь видит только "starting electron app..."
 *     и тишину. Здесь мы параллельно следим за бэкендом на порту 8080 и, если
 *     приложение умерло, печатаем конкретную подсказку.
 *
 * Использование:  npm run dev
 */

import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { activateDesktop, desktopPipe, startDesktop } from './desktop-startup.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.WEBUI_PORT || 8080)
const HEALTH = `http://127.0.0.1:${PORT}/health`
const backendScript = path.join(ROOT, 'scripts', 'backend.mjs')
const provisionRagScript = path.join(ROOT, 'scripts', 'provision-rag.mjs')
const ttsScript = path.join(ROOT, 'scripts', 'piper-tts-server.mjs')
const TTS_PORT = Number(process.env.ROMAWEBUI_TTS_PORT || 8091)
const TTS_HEALTH = `http://127.0.0.1:${TTS_PORT}/health`
// YOLO and F5-TTS are started lazily by Electron when their workspace is used.

const isWin = process.platform === 'win32'
const BIN_DIR = path.join(ROOT, 'node_modules', '.bin')

/**
 * Node.js 24 refuses to spawn .cmd shims directly (CVE-2024-27980 hardening),
 * so we locate the real JS entry point and run it with the current Node binary.
 */
function resolveCli(pkg, binName) {
  const pkgJson = path.join(ROOT, 'node_modules', pkg, 'package.json')
  if (existsSync(pkgJson)) {
    try {
      const parsed = JSON.parse(readFileSync(pkgJson, 'utf8'))
      const rel = typeof parsed.bin === 'string' ? parsed.bin : parsed.bin?.[binName]
      if (rel) {
        const full = path.join(ROOT, 'node_modules', pkg, rel)
        if (existsSync(full)) return full
      }
    } catch {
      /* fall through to the shim lookup */
    }
  }
  const candidates = isWin ? [`${binName}.cmd`, `${binName}.exe`, binName] : [binName]
  for (const c of candidates) {
    const full = path.join(BIN_DIR, c)
    if (existsSync(full)) return full
  }
  return null
}

// 1. Критично: убираем переменную, ломающую запуск Electron
delete process.env.ELECTRON_RUN_AS_NODE

const activationPipe = desktopPipe(ROOT)
if (await activateDesktop(activationPipe)) {
  console.log('[+] Открыто уже запущенное окно RomaWebUI.')
  process.exit(0)
}

const isBackendReady = async () => {
  try {
    const res = await fetch(HEALTH, { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch {
    return false
  }
}

let backendProcess = null
let ttsProcess = null
let knowledgeProcess = null
const startupController = new AbortController()

// Only services started by this launcher are stored in these variables. This
// lets a normal window close release their ports without touching an already
// running backend that the user started separately.
const stopManagedServices = async () => {
  startupController.abort()
  await Promise.all([backendProcess, ttsProcess, knowledgeProcess].filter(Boolean).map((service) => {
    if (!service.pid || service.exitCode !== null || service.signalCode !== null) return
    if (!isWin) { try { service.kill() } catch {}; return }
    // backend.mjs owns a Python child: release that child too, rather than
    // leaving an orphaned server after the window closes.
    return new Promise((resolve) => {
      execFile('taskkill.exe', ['/PID', String(service.pid), '/T', '/F'], { windowsHide: true }, () => resolve())
    })
  }))
}

async function waitForBackend() {
  startupController.signal.throwIfAborted()
  if (await isBackendReady()) return
  startupController.signal.throwIfAborted()
  if (!existsSync(backendScript)) {
    throw new Error('Не найден scripts/backend.mjs')
  }

  console.log(`[i] Запускаю RomaWebUI на http://127.0.0.1:${PORT}…`)
  backendProcess = spawn(process.execPath, [backendScript], {
    cwd: ROOT,
    env: { ...process.env, WEBUI_OPEN_BROWSER: '0' },
    stdio: 'inherit',
    windowsHide: true
  })
  let spawnError
  backendProcess.on('error', (error) => { spawnError = error })

  for (let attempt = 0; attempt < 240; attempt++) {
    startupController.signal.throwIfAborted()
    if (spawnError) throw spawnError
    if (backendProcess.exitCode !== null) throw new Error(`Сервер завершился с кодом ${backendProcess.exitCode}`)
    if (await isBackendReady()) {
      console.log(`[+] Бэкенд готов: http://127.0.0.1:${PORT}\n`)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  throw new Error(`Open WebUI не ответил на ${HEALTH} за две минуты.`)
}

async function isTtsReady() {
  try {
    const response = await fetch(TTS_HEALTH, { signal: AbortSignal.timeout(1500) })
    const state = await response.json()
    return response.ok && state?.ready === true
  } catch {
    return false
  }
}

async function startTts() {
  startupController.signal.throwIfAborted()
  if (await isTtsReady()) return
  startupController.signal.throwIfAborted()
  if (!existsSync(ttsScript)) throw new Error('Не найден scripts/piper-tts-server.mjs')

  console.log('[i] Запускаю локальную озвучку…')
  ttsProcess = spawn(process.execPath, [ttsScript], {
    cwd: ROOT,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true
  })
  let spawnError
  ttsProcess.on('error', (error) => { spawnError = error })

  for (let attempt = 0; attempt < 20; attempt++) {
    startupController.signal.throwIfAborted()
    if (spawnError) throw spawnError
    if (ttsProcess.exitCode !== null) throw new Error(`Piper завершился с кодом ${ttsProcess.exitCode}`)
    if (await isTtsReady()) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('локальная озвучка Piper не запустилась')
}

async function provisionRag() {
  startupController.signal.throwIfAborted()
  if (!existsSync(provisionRagScript)) {
    throw new Error('Не найден scripts/provision-rag.mjs')
  }

  const exitCode = await new Promise((resolve, reject) => {
    knowledgeProcess = spawn(process.execPath, [provisionRagScript], {
      cwd: ROOT,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true
    })
    knowledgeProcess.on('error', reject)
    knowledgeProcess.on('exit', (code) => resolve(code ?? 1))
  })

  if (exitCode !== 0) throw new Error('не удалось подготовить локальную базу знаний')
}

let backendUp = false
const watcher = setInterval(async () => {
  backendUp = await isBackendReady()
}, 1500)

console.log('=== Запускаю приложение RomaWebUI ===\n')

// Запускаем electron-vite напрямую из node_modules/.bin: так не нужен shell,
// а значит не нужны и предупреждения о неэкранированных аргументах.
const evBin = resolveCli('electron-vite', 'electron-vite')
if (!evBin) {
  clearInterval(watcher)
  await stopManagedServices()
  console.error('[X] Не найден electron-vite в node_modules — выполните npm install')
  process.exit(1)
}

// Если нашли .cmd-шим (не JS-файл), запускаем его через текущий Node
const isJsEntry = evBin.endsWith('.js') || evBin.endsWith('.cjs') || evBin.endsWith('.mjs')
// Windows 11 builds 26200+ can terminate Electron's sandboxed browser process
// before JavaScript is evaluated (STATUS_BREAKPOINT / 0x80000003). Passing the
// switch through electron-vite makes Electron apply it during native startup.
const electronArgs = isWin ? ['--no-sandbox'] : []
const devArgs = ['dev', ...(electronArgs.length ? ['--', ...electronArgs] : [])]
const electronEnv = { ...process.env, ROMAWEBUI_EXTERNAL_BACKEND: '1', ROMAWEBUI_LAUNCH_PIPE: activationPipe }
const { child } = startDesktop({
  openWindow: () => isJsEntry
    ? spawn(process.execPath, [evBin, ...devArgs], { cwd: ROOT, env: electronEnv, stdio: 'inherit', windowsHide: true })
    : spawn(evBin, devArgs, { cwd: ROOT, env: electronEnv, stdio: 'inherit', windowsHide: true }),
  prepareBackend: async () => { await waitForBackend(); backendUp = true },
  prepareSpeech: startTts,
  prepareKnowledge: provisionRag,
  onError: (name, error) => console.warn(`[!] ${name}: ${error.message}`),
  signal: startupController.signal
})

child.on('error', async (e) => {
  clearInterval(watcher)
  await stopManagedServices()
  console.error(`\n[X] Не удалось запустить electron-vite: ${e.message}`)
  process.exit(1)
})

child.on('exit', async (code) => {
  clearInterval(watcher)
  await stopManagedServices()
  console.log('')

  const crashed = code !== 0 && code !== null

  if (!crashed) {
    // Нормальный сценарий: пользователь сам закрыл окно приложения.
    console.log('[i] Приложение закрыто.')
    if (backendUp) {
      console.log(`    Бэкенд работал на http://127.0.0.1:${PORT}`)
    }
  } else if (backendUp) {
    console.log(`[i] Приложение завершилось (код ${code}), но бэкенд работал.`)
    console.log(`    Если окно не отобразилось — интерфейс доступен в браузере:`)
    console.log(`    http://127.0.0.1:${PORT}`)
  } else {
    console.log(`[!] Приложение завершилось (код ${code}), но бэкенд продолжает работать.`)
    console.log(`    Интерфейс доступен на http://127.0.0.1:${PORT}`)
  }

  process.exit(code ?? 0)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    clearInterval(watcher)
    await stopManagedServices()
    try {
      child.kill()
    } catch {}
    process.exit(0)
  })
}
