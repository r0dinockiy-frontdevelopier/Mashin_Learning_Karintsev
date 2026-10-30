#!/usr/bin/env node
/**
 * Creates the local knowledge base used by the single RomaWebUI chat model.
 *
 * This script is deliberately idempotent: it never deletes user knowledge or
 * chats. It creates one managed collection, uploads only missing bundled
 * documents, and makes that collection part of the Qwen workspace model.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KNOWLEDGE_DIR = path.join(ROOT, 'knowledge')
const BASE_URL = `http://127.0.0.1:${Number(process.env.WEBUI_PORT || 8080)}`
const KNOWLEDGE_NAME = 'RomaWebUI: локальная база знаний'
const KNOWLEDGE_DESCRIPTION = 'Проверенные справочные материалы о КНИТУ, Казани и Удмуртии.'
const QWEN_MODEL_ID = 'Qwen'
const QWEN_BASE_MODEL_ID = 'qwen2.5:3b'
const DOCUMENTS = ['knrtu.md', 'kazan-landmarks.md', 'udmurtia.md']
const QWEN_SYSTEM_PROMPT = [
  'Ты — локальный помощник RomaWebUI. Отвечай по-русски, кратко и по существу.',
  'Для вопросов о КНИТУ, Казани и Удмуртии используй найденный контекст из базы знаний, а не угадывай значения сокращений.',
  'КНИТУ — Казанский национальный исследовательский технологический университет. Не подменяй его другими организациями.',
  'Если в контексте нет ответа, прямо скажи об этом, не выдумывай факты.'
].join('\n')

function fail(message) {
  throw new Error(`RAG provisioning: ${message}`)
}

async function parseResponse(response, endpoint) {
  if (!response.ok) {
    fail(`${response.status} while requesting ${endpoint}`)
  }

  const type = response.headers.get('content-type') || ''
  return type.includes('application/json') ? response.json() : null
}

async function signIn() {
  const endpoint = '/api/v1/auths/signin'
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // WEBUI_AUTH=false maps this local-only account to the existing desktop
    // profile. The token is kept only in memory and is never logged.
    body: JSON.stringify({ email: 'admin@localhost', password: 'admin' }),
    signal: AbortSignal.timeout(15_000)
  })
  const session = await parseResponse(response, endpoint)
  if (!session?.token) fail('local sign-in did not return a session token')
  return session.token
}

function api(token, endpoint, init = {}) {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${token}`)
  return fetch(`${BASE_URL}${endpoint}`, { ...init, headers, signal: AbortSignal.timeout(120_000) }).then((response) =>
    parseResponse(response, endpoint)
  )
}

async function getOrCreateKnowledge(token) {
  const listed = await api(token, '/api/v1/knowledge/')
  const existing = listed?.items?.find((item) => item.name === KNOWLEDGE_NAME)
  if (existing) return existing

  return api(token, '/api/v1/knowledge/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: KNOWLEDGE_NAME, description: KNOWLEDGE_DESCRIPTION })
  })
}

async function uploadMissingDocuments(token, knowledge) {
  const linkedFiles = await api(token, `/api/v1/knowledge/${encodeURIComponent(knowledge.id)}/files`)
  const uploadedNames = new Set((linkedFiles?.items || []).map((file) => file.filename || file.name))

  for (const filename of DOCUMENTS) {
    if (uploadedNames.has(filename)) continue

    const contents = await readFile(path.join(KNOWLEDGE_DIR, filename))
    const form = new FormData()
    form.set('file', new Blob([contents], { type: 'text/markdown' }), filename)
    form.set('metadata', JSON.stringify({ knowledge_id: knowledge.id, source: 'roma-webui-bundled-rag' }))

    await api(token, '/api/v1/files/?process=true&process_in_background=false', {
      method: 'POST',
      body: form
    })
    console.log(`[+] Добавлен документ знаний: ${filename}`)
  }
}

async function getOrCreateQwenModel(token) {
  const endpoint = `/api/v1/models/model?id=${encodeURIComponent(QWEN_MODEL_ID)}`
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000)
  })

  if (response.status === 404) {
    return api(token, '/api/v1/models/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: QWEN_MODEL_ID,
        name: 'Qwen',
        base_model_id: QWEN_BASE_MODEL_ID,
        params: { function_calling: 'legacy', system: QWEN_SYSTEM_PROMPT },
        meta: {},
        is_active: true
      })
    })
  }

  return parseResponse(response, endpoint)
}

async function attachKnowledgeToQwen(token, knowledge) {
  const model = await getOrCreateQwenModel(token)
  const existingKnowledge = Array.isArray(model.meta?.knowledge) ? model.meta.knowledge : []
  const knowledgeItem = { id: knowledge.id, type: 'collection', name: knowledge.name }
  const knowledgeItems = [...existingKnowledge.filter((item) => item?.id !== knowledge.id), knowledgeItem]

  await api(token, '/api/v1/models/model/update', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: model.id,
      name: 'Qwen',
      base_model_id: QWEN_BASE_MODEL_ID,
      params: { ...(model.params || {}), function_calling: 'legacy', system: QWEN_SYSTEM_PROMPT },
      meta: { ...(model.meta || {}), knowledge: knowledgeItems },
      is_active: true,
      access_grants: model.access_grants || []
    })
  })
}

async function setFixedModelDefaults(token) {
  const current = await api(token, '/api/v1/configs/models')
  await api(token, '/api/v1/configs/models', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...current,
      DEFAULT_MODELS: QWEN_MODEL_ID,
      DEFAULT_PINNED_MODELS: QWEN_MODEL_ID,
      MODEL_ORDER_LIST: [QWEN_MODEL_ID]
    })
  })
}

try {
  const token = await signIn()
  const knowledge = await getOrCreateKnowledge(token)
  await uploadMissingDocuments(token, knowledge)
  await attachKnowledgeToQwen(token, knowledge)
  await setFixedModelDefaults(token)
  console.log('[+] RAG готов: Qwen подключён к локальной базе знаний.')
} catch (error) {
  console.error(`[X] ${error.message}`)
  process.exitCode = 1
}
