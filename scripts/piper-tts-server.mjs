#!/usr/bin/env node
/**
 * Private loopback-only endpoint used by the embedded chat for local Piper
 * speech. Keeping synthesis outside Electron's IPC prevents Windows COM/IPC
 * failures from being rendered as chat messages.
 */

import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const APP_DIR = path.join(os.homedir(), 'AppData', 'Roaming', 'open-webui')
const PYTHON = path.join(APP_DIR, 'python', 'python.exe')
const HELPER = path.join(ROOT, 'scripts', 'piper-tts.py')
const VOICES_DIR = path.join(APP_DIR, 'piper-voices')
const AUDIO_DIR = path.join(APP_DIR, 'piper-audio')
const HOST = '127.0.0.1'
const PORT = Number(process.env.ROMAWEBUI_TTS_PORT || 8091)

const sendJson = (response, status, data) => {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*'
  })
  response.end(JSON.stringify(data))
}

const synthesize = (text, outputPath) => new Promise((resolve, reject) => {
  execFile(
    PYTHON,
    [
      HELPER,
      '--voices-dir', VOICES_DIR,
      '--output', outputPath,
      '--text-base64', Buffer.from(text, 'utf8').toString('base64')
    ],
    { windowsHide: true, timeout: 90_000, maxBuffer: 1024 * 1024 },
    (error, _stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message)))
      else resolve()
    }
  )
})

const server = createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type'
    })
    response.end()
    return
  }

  if (request.method === 'GET' && request.url === '/health') {
    sendJson(response, 200, { ready: existsSync(PYTHON) && existsSync(HELPER) })
    return
  }

  if (request.method !== 'POST' || request.url !== '/speak') {
    sendJson(response, 404, { error: 'Not found' })
    return
  }

  let raw = ''
  for await (const chunk of request) {
    raw += chunk
    if (raw.length > 32_000) {
      sendJson(response, 413, { error: 'Text is too long' })
      return
    }
  }

  let text = ''
  try {
    text = String(JSON.parse(raw).text || '').trim().slice(0, 2000)
  } catch {
    sendJson(response, 400, { error: 'Invalid request' })
    return
  }
  if (!text) {
    sendJson(response, 400, { error: 'Text is empty' })
    return
  }
  if (!existsSync(PYTHON) || !existsSync(HELPER)) {
    sendJson(response, 503, { error: 'Локальная озвучка Piper не установлена.' })
    return
  }

  const outputPath = path.join(AUDIO_DIR, `reply-${Date.now()}-${Math.random().toString(16).slice(2)}.wav`)
  try {
    await mkdir(AUDIO_DIR, { recursive: true })
    await synthesize(text, outputPath)
    const wav = await readFile(outputPath)
    response.writeHead(200, {
      'content-type': 'audio/wav',
      'content-length': wav.length,
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    })
    response.end(wav)
  } catch (error) {
    console.error('[tts] Piper synthesis failed:', error instanceof Error ? error.message : error)
    sendJson(response, 500, { error: 'Не удалось подготовить локальный голосовой ответ.' })
  } finally {
    await rm(outputPath, { force: true }).catch(() => {})
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[tts] Piper is ready at http://${HOST}:${PORT}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)))
}
