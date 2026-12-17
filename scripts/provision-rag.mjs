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
const QWEN_KNOWLEDGE_NAME = `${KNOWLEDGE_NAME} (Qwen3)`
const KNOWLEDGE_DESCRIPTION = 'Проверенные справочные материалы о КНИТУ, Казани и Удмуртии.'
const QWEN_MODEL_ID = 'Qwen'
const QWEN_BASE_MODEL_ID = 'qwen2.5:3b'
const DOCUMENTS = ['knrtu.md', 'kazan-landmarks.md', 'udmurtia.md']
const EMBEDDING_ENDPOINT = '/api/v1/retrieval/embedding'
const QWEN_EMBEDDING_MODEL = 'qwen3-embedding:4b'
const MANAGED_NAMES = new Set([KNOWLEDGE_NAME, QWEN_KNOWLEDGE_NAME])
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
    redirect: 'error',
    signal: AbortSignal.timeout(15_000)
  })
  const session = await parseResponse(response, endpoint)
  if (!session?.token) fail('local sign-in did not return a session token')
  return session.token
}

function api(token, endpoint, init = {}) {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${token}`)
  return fetch(`${BASE_URL}${endpoint}`, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(120_000) }).then((response) =>
    parseResponse(response, endpoint)
  )
}

function isQwenEmbedding(config) {
  return config.RAG_EMBEDDING_ENGINE === 'ollama' && config.RAG_EMBEDDING_MODEL === QWEN_EMBEDDING_MODEL
}

export function canSwitchBundledEmbedding(previous, knowledge, filePages, fileCount) {
  if (
    previous.RAG_EMBEDDING_ENGINE !== '' ||
    previous.RAG_EMBEDDING_MODEL !== 'sentence-transformers/all-MiniLM-L6-v2' ||
    !Array.isArray(knowledge.items) || knowledge.total !== knowledge.items.length ||
    filePages.length !== knowledge.items.length ||
    knowledge.items.some((item) => !MANAGED_NAMES.has(item.name))
  ) return false

  const ids = new Set()
  for (const page of filePages) {
    if (!Array.isArray(page.items) || page.total !== page.items.length) return false
    for (const file of page.items) {
      if (!file.id || !DOCUMENTS.includes(file.filename)) return false
      ids.add(file.id)
    }
  }
  return ids.size === fileCount
}

const updateEmbedding = (token, settings) => api(token, `${EMBEDDING_ENDPOINT}/update`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(settings)
})

async function checkQwenEmbedding(settings) {
  const configuredUrl = new URL(settings.ollama_config?.url || 'http://127.0.0.1:11434')
  const probeUrl = new URL(process.env.ROMAWEBUI_OLLAMA_PROBE_URL || configuredUrl)
  const allowedHosts = ['127.0.0.1', 'localhost', '[::1]', 'ollama']
  if (configuredUrl.protocol !== 'http:' || !allowedHosts.includes(configuredUrl.hostname) ||
      configuredUrl.username || configuredUrl.password || probeUrl.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(probeUrl.hostname)) {
    fail('для переноса индекса нужен локальный Ollama или контейнер compose с пробным адресом')
  }
  const response = await fetch(new URL('/api/embed', probeUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: QWEN_EMBEDDING_MODEL, input: 'КНИТУ', keep_alive: 0 }),
    redirect: 'error',
    signal: AbortSignal.timeout(90_000)
  })
  const result = response.ok ? await response.json() : null
  if (result?.embeddings?.[0]?.length !== 2560) fail('Ollama не вернула эмбеддинг Qwen3 размером 2560')
  return configuredUrl.origin
}

async function getOrCreateKnowledge(token, listed, name) {
  const existing = listed.items.find((item) => item.name === name)
  if (existing) return existing

  return api(token, '/api/v1/knowledge/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, description: KNOWLEDGE_DESCRIPTION })
  })
}

async function uploadMissingDocuments(token, knowledge) {
  const endpoint = `/api/v1/knowledge/${encodeURIComponent(knowledge.id)}/files`
  const linkedFiles = await api(token, endpoint)
  const uploadedNames = new Set((linkedFiles?.items || []).map((file) => file.filename || file.name))

  for (const filename of DOCUMENTS) {
    if (uploadedNames.has(filename)) continue

    const contents = await readFile(path.join(KNOWLEDGE_DIR, filename))
    const form = new FormData()
    form.set('file', new Blob([contents], { type: 'text/markdown' }), filename)
    form.set('metadata', JSON.stringify({ knowledge_id: knowledge.id, source: 'roma-webui-bundled-rag' }))

    const uploaded = await api(token, '/api/v1/files/?process=true&process_in_background=false', {
      method: 'POST',
      body: form
    })
    const status = uploaded?.id && await api(token, `/api/v1/files/${encodeURIComponent(uploaded.id)}/process/status`)
    if (status?.status !== 'completed') fail(`не удалось индексировать ${filename}`)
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

async function attachKnowledgeToQwen(token, knowledge, oldCollectionIds) {
  const model = await getOrCreateQwenModel(token)
  const existingKnowledge = Array.isArray(model.meta?.knowledge) ? model.meta.knowledge : []
  const knowledgeItem = { id: knowledge.id, type: 'collection', name: knowledge.name }
  const knowledgeItems = [...existingKnowledge.filter((item) => !oldCollectionIds.has(item?.id)), knowledgeItem]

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

async function provision() {
  const token = await signIn()
  const listed = await api(token, '/api/v1/knowledge/')
  const previous = await api(token, EMBEDDING_ENDPOINT)
  let useQwen = isQwenEmbedding(previous)
  let changed = false

  if (!useQwen) {
    const managed = listed.items.filter((item) => MANAGED_NAMES.has(item.name))
    const [fileCount, ...filePages] = await Promise.all([
      api(token, '/api/v1/files/count'),
      ...managed.map(({ id }) => api(token, `/api/v1/knowledge/${encodeURIComponent(id)}/files`))
    ])
    if (canSwitchBundledEmbedding(previous, listed, filePages, fileCount)) {
      try {
        const url = await checkQwenEmbedding(previous)
        changed = true
        useQwen = isQwenEmbedding(await updateEmbedding(token, {
          ...previous,
          RAG_EMBEDDING_ENGINE: 'ollama',
          RAG_EMBEDDING_MODEL: QWEN_EMBEDDING_MODEL,
          ollama_config: { ...previous.ollama_config, url }
        }))
        if (!useQwen) fail('Open WebUI не применил Qwen3')
      } catch {
        if (changed) await updateEmbedding(token, previous)
        changed = false
        console.warn('[!] Не удалось включить Qwen3. Сохранена текущая модель эмбеддингов.')
      }
    } else {
      console.warn('[!] Сохранена текущая модель эмбеддингов Open WebUI: обнаружены пользовательские данные или настройки.')
    }
  }

  const prepareCollection = async (name) => {
    const knowledge = await getOrCreateKnowledge(token, listed, name)
    await uploadMissingDocuments(token, knowledge)
    const managedIds = new Set([
      knowledge.id,
      ...listed.items.filter((item) => MANAGED_NAMES.has(item.name)).map((item) => item.id)
    ])
    await attachKnowledgeToQwen(token, knowledge, managedIds)
  }

  try {
    await prepareCollection(useQwen ? QWEN_KNOWLEDGE_NAME : KNOWLEDGE_NAME)
  } catch (error) {
    if (!changed) throw error
    await updateEmbedding(token, previous)
    console.warn('[!] Новый индекс Qwen3 не подготовился. Возвращена предыдущая модель эмбеддингов.')
    await prepareCollection(KNOWLEDGE_NAME)
  }
  await setFixedModelDefaults(token)
  console.log('[+] RAG готов: Qwen подключён к локальной базе знаний.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await provision()
  } catch (error) {
    console.error(`[X] ${error.message}`)
    process.exitCode = 1
  }
}
