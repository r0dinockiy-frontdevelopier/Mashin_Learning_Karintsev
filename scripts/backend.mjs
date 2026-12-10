#!/usr/bin/env node
/**
 * scripts/backend.mjs — запуск Python-бэкенда Open WebUI без Electron.
 *
 * Делает ровно то же, что делает Electron-приложение при старте локального сервера:
 *   1. читает envVars из config.json
 *   2. готовит окружение (PATH + PYTHONIOENCODING + DATA_DIR + WEBUI_SECRET_KEY)
 *   3. запускает тот же исполняемый файл Open WebUI, что и Electron
 *   4. дожидается ответа на /health; браузер не открывается сам
 *
 * Использование:  npm run backend
 */

import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ensureDockerServices } from './docker-startup.mjs'

const APP_DIR = path.join(os.homedir(), 'AppData', 'Roaming', 'open-webui')
const DATA_DIR = path.join(APP_DIR, 'data')
const PY_DIR = path.join(APP_DIR, 'python')
const PY_EXE = path.join(PY_DIR, 'python.exe')
const OPEN_WEBUI_EXE = path.join(PY_DIR, 'Scripts', 'open-webui.exe')
const CONFIG_PATH = path.join(APP_DIR, 'config.json')

const PORT = Number(process.env.WEBUI_PORT || 8080)
const HOST = '127.0.0.1'
const PGVECTOR_PORT = Number(process.env.ROMAWEBUI_PGVECTOR_PORT || 55432)

function getLocalPgvectorUrl(databaseUrl) {
  if (!databaseUrl) return null
  try {
    const url = new URL(databaseUrl)
    url.hostname = '127.0.0.1'
    url.port = String(PGVECTOR_PORT)
    return url.toString()
  } catch {
    return null
  }
}

function fail(msg) {
  console.error(`\n[X] ${msg}\n`)
  process.exit(1)
}

if (!existsSync(PY_EXE)) {
  fail(
    `Не найден Python: ${PY_EXE}\n` +
      '    Запустите приложение один раз (npm run dev), чтобы оно установило окружение в %APPDATA%\\open-webui\\python'
  )
}

if (process.platform === 'win32' && !existsSync(OPEN_WEBUI_EXE)) {
  fail(`Не найден Open WebUI: ${OPEN_WEBUI_EXE}`)
}

let config = {}
if (existsSync(CONFIG_PATH)) {
  try {
    config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
  } catch (e) {
    console.warn(`[!] Не удалось прочитать config.json: ${e.message}`)
  }
}

const pgvectorDbUrl = config.envVars?.PGVECTOR_DB_URL || getLocalPgvectorUrl(config.envVars?.DATABASE_URL)

// Точная копия pythonEnv() из src/main/utils/index.ts
const env = {
  ...process.env,
  PATH: `${PY_DIR};${process.env.PATH || ''}`,
  PYTHONIOENCODING: 'utf-8',
  PYTHONUNBUFFERED: '1',
  ...(config.envVars || {}),
  DATA_DIR,
  PYTHONUNBUFFERED: '1',
  // The standalone development backend is bound to loopback only.  Disable
  // Open WebUI's upstream login flow so RomaWebUI opens directly in chat.
  WEBUI_AUTH: 'false',
  // Keep the local RAG stack deterministic: one Russian-capable embedding
  // model in Ollama and the PostgreSQL vector store provisioned by RomaWebUI.
  VECTOR_DB: 'pgvector',
  ...(pgvectorDbUrl ? { PGVECTOR_DB_URL: pgvectorDbUrl } : {}),
  // qwen3-embedding:4b produces 2560-dimensional vectors. pgvector's
  // halfvec type supports this size whereas its regular vector type does not.
  PGVECTOR_INITIALIZE_MAX_VECTOR_LENGTH: '2560',
  PGVECTOR_USE_HALFVEC: 'true',
  RAG_EMBEDDING_ENGINE: 'ollama',
  RAG_EMBEDDING_MODEL: 'qwen3-embedding:4b',
  WHISPER_MODEL: 'base',
  WHISPER_LANGUAGE: 'ru',
  DEFAULT_MODELS: 'Qwen'
}

// Ключ подписи сессий — тот же, что использует приложение
const keyFile = path.join(DATA_DIR, '.key')
if (existsSync(keyFile)) {
  env.WEBUI_SECRET_KEY = readFileSync(keyFile, 'utf8').trim()
}

// Эти переменные ломают разбор ошибок PostgreSQL на нечитаемую кириллицу
delete env.LANG
delete env.LC_ALL
delete env.LC_MESSAGES

console.log('=== Параметры окружения ===')
for (const k of [
  'DATABASE_URL',
  'OLLAMA_BASE_URL',
  'PGCLIENTENCODING',
  'PYTHONUTF8',
  'ENABLE_DB_MIGRATIONS'
]) {
  if (env[k]) console.log(`  ${k}: задана`)
}
console.log('')

/**
 * Если сервер уже запущен (например, оставшимся процессом от предыдущего
 * запуска), не пытаемся занять порт.
 */
async function alreadyRunning() {
  try {
    const res = await fetch(`http://${HOST}:${PORT}/health`, {
      signal: AbortSignal.timeout(2000)
    })
    return res.ok
  } catch {
    return false
  }
}

function openBrowser(url) {
  const cmd =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref()
}

if (await alreadyRunning()) {
  console.log(`[i] Сервер уже запущен на http://${HOST}:${PORT}`)
  if (process.env.WEBUI_OPEN_BROWSER === '1') openBrowser(`http://${HOST}:${PORT}`)
  process.exit(0)
}

// A desktop shortcut must also work after a Windows restart, when Docker and
// its existing containers have not been opened manually yet.
const localContainerPorts = []
for (const address of [pgvectorDbUrl, env.OLLAMA_BASE_URL]) {
  try {
    const url = new URL(address)
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      const port = Number(url.port || (url.protocol === 'http:' ? 80 : 5432))
      if (port === PGVECTOR_PORT || port === 11434) localContainerPorts.push(port)
    }
  } catch { /* A malformed custom URL is reported by the backend itself. */ }
}
if (process.platform === 'win32' && localContainerPorts.length) {
  try { await ensureDockerServices({ ports: localContainerPorts }) }
  catch (error) { fail(error.message) }
}

const command = process.platform === 'win32' ? OPEN_WEBUI_EXE : PY_EXE
const args = process.platform === 'win32'
  ? ['serve', '--host', HOST, '--port', String(PORT)]
  : ['-m', 'uv', 'run', 'open-webui', 'serve', '--host', HOST, '--port', String(PORT)]
console.log(`=== Запускаю бэкенд: http://${HOST}:${PORT} ===`)
console.log('    Остановить: Ctrl+C\n')

const child = spawn(command, args, { env, stdio: 'inherit' })

child.on('error', (e) => fail(`Не удалось запустить Python: ${e.message}`))

child.on('exit', (code, signal) => {
  if (signal) console.log(`\n[!] Процесс завершён сигналом ${signal}`)
  else console.log(`\n[!] Бэкенд завершился с кодом ${code}`)
  process.exit(code ?? 1)
})

// Браузер открывается только при явном запросе вне desktop-режима.
const health = `http://${HOST}:${PORT}/health`
let opened = false
const timer = setInterval(async () => {
  if (opened) return
  try {
    const res = await fetch(health, { signal: AbortSignal.timeout(2000) })
    if (res.ok) {
      opened = true
      clearInterval(timer)
      console.log(`\n[+] Сервер готов: http://${HOST}:${PORT}`)
      if (process.env.WEBUI_OPEN_BROWSER === '1') openBrowser(`http://${HOST}:${PORT}`)
    }
  } catch {
    /* сервер ещё не готов */
  }
}, 1500)

setTimeout(() => clearInterval(timer), 180_000)

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try {
      child.kill()
    } catch {}
    process.exit(0)
  })
}
