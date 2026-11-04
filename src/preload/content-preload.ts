import { ipcRenderer, contextBridge, webFrame } from 'electron'
import { getFixedQwenModelCss, getLocalBlueThemeCss } from '../renderer/src/lib/browser-first.mjs'

// ─── Desktop ↔ Open WebUI Generic Protocol ──────────────
// This preload is a dumb relay. It passes typed {type, data}
// messages between the embedder (desktop renderer) and the
// Open WebUI page. Business logic lives elsewhere.
// To add new features, just add new event types — this file
// never needs to change.

type EventCallback = (data: any) => void
const eventCallbacks: EventCallback[] = []
let localBlueThemeKey: string | null = null
let fixedQwenModelKey: string | null = null

const applyRomaBrand = () => {
  if (document.title !== 'RomaWebUI') document.title = 'RomaWebUI'
}

const isLocalRomaWebUi = () => ['127.0.0.1', 'localhost'].includes(location.hostname)

let lastRelayedLocalAuthToken = ''

// Native Voice uses the same authenticated loopback session as Chat. The token
// is intentionally relayed only from the local Open WebUI guest and never
// written to the renderer DOM or persisted by the desktop shell.
const relayLocalAuthToken = () => {
  if (!isLocalRomaWebUi()) return
  const token = localStorage.getItem('token') ?? ''
  if (!token || token === lastRelayedLocalAuthToken) return
  lastRelayedLocalAuthToken = token
  ipcRenderer.sendToHost('webview:send', { type: 'token:update', token })
}

const replaceUpstreamOpenWebUiBranding = () => {
  if (!isLocalRomaWebUi()) return

  for (const element of document.querySelectorAll<HTMLElement>('button, a, span, p, div')) {
    if (element.childElementCount === 0 && element.textContent?.trim() === 'Open WebUI') {
      element.textContent = 'RomaWebUI'
      element.setAttribute('data-roma-product-label', '')
      element.setAttribute('aria-label', 'RomaWebUI')
    }
  }

  for (const image of document.querySelectorAll<HTMLImageElement>('img')) {
    const source = image.getAttribute('src') ?? ''
    const alt = image.getAttribute('alt') ?? ''
    const isDefaultOpenWebUiMark =
      /open\s*webui/i.test(alt) ||
      /\/static\/favicon\.png(?:[?#]|$)/i.test(source) ||
      /open[-_]?webui/i.test(source)

    if (isDefaultOpenWebUiMark) {
      image.setAttribute('data-roma-upstream-logo', '')
      image.setAttribute('aria-hidden', 'true')
    }
  }
}

const isReadAloudControl = (button: HTMLButtonElement) => {
  const label = [
    button.getAttribute('aria-label'),
    button.getAttribute('title'),
    button.dataset.tooltipContent,
    button.dataset.tooltip,
    button.textContent
  ]
    .filter(Boolean)
    .join(' ')

  return /read aloud|speak|listen|text to speech|озвуч|прочитать|прослуш/i.test(label)
}

const getAssistantTextForSpeech = (button: HTMLButtonElement) => {
  const message = button.closest<HTMLElement>(
    '[data-message-id], [id^="message-"], [class*="message"], [role="listitem"], li, article'
  )
  const content = message?.querySelector<HTMLElement>('[class*="prose"], .markdown, [data-message-content]') ?? message
  return content?.innerText?.replace(/\s+/g, ' ').trim() ?? ''
}

let activeSpeechAudio: HTMLAudioElement | null = null
let activeSpeechAudioUrl: string | null = null

const stopLocalSpeechPlayback = () => {
  activeSpeechAudio?.pause()
  activeSpeechAudio = null
  if (activeSpeechAudioUrl) URL.revokeObjectURL(activeSpeechAudioUrl)
  activeSpeechAudioUrl = null
}

const playPiperAudio = (audioBlob: Blob) => {
  return new Promise<void>((resolve, reject) => {
    stopLocalSpeechPlayback()
    const audioUrl = URL.createObjectURL(audioBlob)
    activeSpeechAudioUrl = audioUrl
    const audio = new Audio(audioUrl)
    activeSpeechAudio = audio
    audio.onended = () => {
      stopLocalSpeechPlayback()
      resolve()
    }
    audio.onerror = () => {
      stopLocalSpeechPlayback()
      reject(new Error('Не удалось воспроизвести локальный голосовой ответ.'))
    }
    void audio.play().catch(() => {
      stopLocalSpeechPlayback()
      reject(new Error('Браузер заблокировал воспроизведение локального голосового ответа.'))
    })
  })
}

const requestDesktopBridge = (data: Record<string, unknown>, timeoutMs = 15_000) => {
  return new Promise<any>((resolve, reject) => {
    const id = Math.random().toString(36).slice(2)
    const timeout = window.setTimeout(() => {
      ipcRenderer.removeListener('desktop:response', handler)
      reject(new Error('Локальный модуль не ответил вовремя.'))
    }, timeoutMs)
    const handler = (_event: unknown, response: any) => {
      if (response?._responseId !== id) return
      window.clearTimeout(timeout)
      ipcRenderer.removeListener('desktop:response', handler)
      resolve(response.data)
    }
    ipcRenderer.on('desktop:response', handler)
    ipcRenderer.sendToHost('webview:send', { ...data, _requestId: id })
  })
}

const playBase64Audio = async (base64: string, mimeType = 'audio/wav') => {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
  await playPiperAudio(new Blob([bytes], { type: mimeType }))
}

const requestDesktopSpeech = async (text: string) => {
  if (!text) return

  stopLocalSpeechPlayback()
  try {
    const settings = await requestDesktopBridge({ type: 'getF5Settings' })
    if (settings?.voiceId) {
      const f5 = await requestDesktopBridge({ type: 'f5Speak', text }, 200_000)
      if (f5?.audioBase64) {
        await playBase64Audio(f5.audioBase64, f5.mimeType)
        return
      }
      // Piper remains a safe, immediate fallback when F5 is unavailable.
      console.warn('RomaWebUI F5-TTS unavailable; falling back to Piper.')
    }
  } catch {
    // Do not show a technical trace inside chat. Continue with its default
    // local voice instead, which preserves the assistant answer and playback.
    console.warn('RomaWebUI F5-TTS request failed; falling back to Piper.')
  }

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 90_000)
  try {
    const response = await fetch('http://127.0.0.1:8091/speak', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null)
      throw new Error(error?.error ?? 'Не удалось подготовить локальный голосовой ответ.')
    }
    await playPiperAudio(await response.blob())
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Локальная озвучка не ответила вовремя.')
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

let speechControlsAttached = false

const attachLocalSpeechControls = () => {
  if (speechControlsAttached || !isLocalRomaWebUi()) return
  speechControlsAttached = true

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element | null
      const button = target?.closest<HTMLButtonElement>('button')
      if (!button || !isReadAloudControl(button)) return

      const text = getAssistantTextForSpeech(button)
      if (!text) return

      event.preventDefault()
      event.stopImmediatePropagation()
      void requestDesktopSpeech(text).catch((error) => console.error('RomaWebUI speech failed:', error))
    },
    true
  )
}

// ─── Continuous local voice conversation ────────────────────────────────
// This lives in the local Open WebUI guest so it can use the actual microphone
// and chat DOM, while the main Electron process keeps STT/TTS local to Windows.
const SILENCE_DURATION_MS = 1200
const SILENCE_THRESHOLD = 0.018
const MIN_SPEECH_DURATION_MS = 350

type VoiceConversationPhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'error'

let voiceConversationActive = false
let voiceConversationPhase: VoiceConversationPhase = 'idle'
let voiceConversationRecorder: MediaRecorder | null = null
let voiceConversationStream: MediaStream | null = null
let voiceConversationContext: AudioContext | null = null
let voiceConversationAnalyser: AnalyserNode | null = null
let voiceConversationFrame: number | null = null
let voiceConversationChunks: Blob[] = []
let voiceConversationSpeechAt = 0
let voiceConversationSilenceAt = 0
let voiceConversationFinishing = false
let lastVoiceTranscript = ''
let lastSpokenMessageId = ''

const voiceStatusText: Record<VoiceConversationPhase, string> = {
  idle: '',
  listening: 'Слушаю',
  transcribing: 'Распознаю',
  thinking: 'Думаю',
  speaking: 'Говорю',
  error: 'Ошибка голосового режима'
}

const getVoiceConversationStatus = () => {
  let status = document.querySelector<HTMLElement>('[data-roma-voice-conversation]')
  if (status) return status

  status = document.createElement('div')
  status.setAttribute('data-roma-voice-conversation', '')
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  Object.assign(status.style, {
    position: 'fixed',
    left: '50%',
    bottom: '96px',
    transform: 'translateX(-50%)',
    zIndex: '9999',
    padding: '10px 16px',
    borderRadius: '999px',
    background: 'rgba(6, 29, 64, 0.94)',
    border: '1px solid rgba(111, 190, 255, 0.55)',
    color: '#ffffff',
    fontSize: '14px',
    fontWeight: '600',
    boxShadow: '0 8px 26px rgba(0, 0, 0, 0.32)'
  })
  document.body.append(status)
  return status
}

const setVoiceConversationPhase = (phase: VoiceConversationPhase, detail = '') => {
  voiceConversationPhase = phase
  const status = getVoiceConversationStatus()
  const text = detail || voiceStatusText[phase]
  status.textContent = text
  status.dataset.state = voiceConversationPhase
  status.hidden = !text
}

const resetVoiceConversationAudio = () => {
  if (voiceConversationFrame !== null) {
    cancelAnimationFrame(voiceConversationFrame)
    voiceConversationFrame = null
  }
  if (voiceConversationRecorder && voiceConversationRecorder.state !== 'inactive') {
    voiceConversationRecorder.onstop = null
    voiceConversationRecorder.stop()
  }
  voiceConversationRecorder = null
  voiceConversationStream?.getTracks().forEach((track) => track.stop())
  voiceConversationStream = null
  voiceConversationContext?.close().catch(() => {})
  voiceConversationContext = null
  voiceConversationAnalyser = null
  voiceConversationChunks = []
  voiceConversationSpeechAt = 0
  voiceConversationSilenceAt = 0
}

const stopVoiceConversation = () => {
  voiceConversationActive = false
  voiceConversationFinishing = false
  resetVoiceConversationAudio()
  stopLocalSpeechPlayback()
  ipcRenderer.sendToHost('webview:send', { type: 'speech:stop' })
  setVoiceConversationPhase('idle')
}

const getChatComposer = () => {
  return (
    document.querySelector<HTMLElement>(
      '#chat-input, #chat-input [contenteditable="true"], #chat-input textarea, #chat-input input'
    ) ?? document.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')
  )
}

type ChatVisionDetection = { label: string }
type ChatVisionResponse = {
  detections?: ChatVisionDetection[]
  imageBase64?: string
}

const groupDetectionsByLabel = (detections: ChatVisionDetection[]) => {
  return detections.reduce<Record<string, number>>((groups, detection) => {
    const label = detection.label?.trim() || 'объект'
    groups[label] = (groups[label] ?? 0) + 1
    return groups
  }, {})
}

const visionObjectWord = (count: number) => {
  const lastTwo = count % 100
  const last = count % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'объектов'
  if (last === 1) return 'объект'
  if (last >= 2 && last <= 4) return 'объекта'
  return 'объектов'
}

const getChatVisionMessages = (composer: HTMLElement) => {
  const composerForm = composer.closest<HTMLFormElement>('form')
  const host = composerForm?.parentElement ?? composer.parentElement
  if (!host) return null

  let messages = host.querySelector<HTMLElement>('[data-roma-chat-vision-messages]')
  if (messages) return messages

  messages = document.createElement('section')
  messages.setAttribute('data-roma-chat-vision-messages', '')
  messages.setAttribute('aria-live', 'polite')
  Object.assign(messages.style, {
    display: 'grid',
    gap: '12px',
    width: 'min(760px, calc(100% - 24px))',
    margin: '12px auto 8px'
  })
  host.insertBefore(messages, composerForm ?? composer)
  return messages
}

const createChatVisionCard = (kind: 'user' | 'assistant', title: string, detail: string) => {
  const card = document.createElement('article')
  card.setAttribute('data-roma-chat-vision-message', kind)
  Object.assign(card.style, {
    justifySelf: kind === 'user' ? 'end' : 'start',
    width: 'min(100%, 540px)',
    border: '1px solid rgba(111, 190, 255, 0.42)',
    borderRadius: '16px',
    background: kind === 'user' ? 'rgba(10, 52, 103, 0.78)' : 'rgba(7, 29, 56, 0.92)',
    color: '#ffffff',
    overflow: 'hidden',
    boxShadow: '0 8px 22px rgba(0, 0, 0, 0.16)'
  })

  const heading = document.createElement('div')
  heading.textContent = title
  Object.assign(heading.style, {
    padding: '10px 14px 2px',
    fontSize: '13px',
    fontWeight: '700'
  })

  const description = document.createElement('p')
  description.textContent = detail
  Object.assign(description.style, {
    margin: '0',
    padding: '2px 14px 10px',
    fontSize: '13px',
    lineHeight: '1.4',
    color: '#d5e9ff'
  })

  card.append(heading, description)
  return card
}

const appendChatVisionImage = (card: HTMLElement, source: string, alt: string) => {
  const image = document.createElement('img')
  image.src = source
  image.alt = alt
  Object.assign(image.style, {
    display: 'block',
    width: '100%',
    maxHeight: '420px',
    objectFit: 'contain',
    background: '#071c38'
  })
  card.append(image)
}

const analyseChatImage = async (file: File, composer: HTMLElement) => {
  const messages = getChatVisionMessages(composer)
  if (!messages) return

  const sourceUrl = URL.createObjectURL(file)
  const userCard = createChatVisionCard('user', 'Вы', 'Изображение отправлено на локальное распознавание.')
  appendChatVisionImage(userCard, sourceUrl, 'Исходное изображение пользователя')
  messages.append(userCard)

  const responseCard = createChatVisionCard('assistant', 'RomaWebUI', 'YOLO ищет объекты на изображении…')
  messages.append(responseCard)

  try {
    const form = new FormData()
    form.append('image', file)
    const response = await fetch('http://127.0.0.1:8092/detect', { method: 'POST', body: form })
    const payload = (await response.json().catch(() => null)) as ChatVisionResponse | null
    if (!response.ok || !payload?.imageBase64) {
      throw new Error('YOLO пока недоступен. Проверьте, что локальный модуль зрения запущен.')
    }

    const detections = payload.detections ?? []
    const groups = groupDetectionsByLabel(detections)
    const details = Object.entries(groups).map(([label, count]) => `${label} — ${count}`)
    const total = detections.length
    const summary = total
      ? `YOLO обнаружил ${total} ${visionObjectWord(total)}: ${details.join(', ')}.`
      : 'YOLO не обнаружил объектов на изображении.'
    const description = responseCard.querySelector('p')
    if (description) description.textContent = summary
    appendChatVisionImage(
      responseCard,
      `data:image/png;base64,${payload.imageBase64}`,
      'Изображение с найденными объектами'
    )
  } catch (error) {
    const description = responseCard.querySelector('p')
    if (description) {
      description.textContent = error instanceof Error
        ? error.message
        : 'Не удалось распознать изображение локально.'
    }
  }
}

let nativeChatImageInterceptAttached = false

const isNativeChatImageInput = (input: HTMLInputElement) => {
  if (input.dataset.romaChatVisionInput === 'handling') return false
  if (!input.files?.length || !input.files.item(0)?.type.startsWith('image/')) return false
  return true
}

const attachNativeChatImageIntercept = () => {
  if (nativeChatImageInterceptAttached || !isLocalRomaWebUi()) return
  nativeChatImageInterceptAttached = true

  document.addEventListener('change', (event) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return
    const composer = getChatComposer()
    if (!composer || !isNativeChatImageInput(input)) return

    const file = input.files?.item(0)
    if (!file) return
    // Capture the built-in Open WebUI attachment before it becomes a multimodal
    // request. The image is routed only to the local YOLO service below.
    event.preventDefault()
    event.stopImmediatePropagation()
    input.setAttribute('data-roma-chat-vision-input', 'handling')
    input.value = ''
    void analyseChatImage(file, composer).finally(() => {
      input.removeAttribute('data-roma-chat-vision-input')
    })
  }, true)
}

const attachChatVisionControl = () => {
  // The existing paperclip is the only photo entry point. Keeping it avoids a
  // second UI control and means a photo without text never reaches Qwen.
  attachNativeChatImageIntercept()
}

type ChatVoice = { id: string; name: string; durationSeconds?: number }

const chatVoiceButtonStyle = {
  border: '1px solid rgba(111, 190, 255, 0.55)',
  borderRadius: '10px',
  padding: '6px 10px',
  background: '#0c2c58',
  color: '#ffffff',
  cursor: 'pointer',
  fontSize: '13px',
  fontWeight: '600'
}

const createChatVoiceButton = (label: string) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  Object.assign(button.style, chatVoiceButtonStyle)
  return button
}

const attachChatVoiceSettings = () => {
  if (!isLocalRomaWebUi()) return
  const composer = getChatComposer()
  if (!composer) return

  const composerForm = composer.closest<HTMLFormElement>('form')
  const host = composerForm ?? composer.parentElement
  if (!host || host.querySelector('[data-roma-chat-voice-settings]')) return

  const control = document.createElement('div')
  control.setAttribute('data-roma-chat-voice-settings', '')
  Object.assign(control.style, {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    margin: '6px 8px 0'
  })

  const toggle = createChatVoiceButton('Голос: Piper')
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-label', 'Настроить голосовые ответы')

  const panel = document.createElement('section')
  panel.hidden = true
  panel.setAttribute('aria-label', 'Настройки голоса RomaWebUI')
  Object.assign(panel.style, {
    position: 'absolute',
    zIndex: '9999',
    bottom: 'calc(100% + 8px)',
    left: '0',
    width: 'min(390px, calc(100vw - 28px))',
    padding: '12px',
    border: '1px solid rgba(111, 190, 255, 0.5)',
    borderRadius: '14px',
    background: '#071c38',
    color: '#ffffff',
    boxShadow: '0 12px 30px rgba(0, 0, 0, 0.35)'
  })

  const status = document.createElement('p')
  status.textContent = 'Проверяю локальную озвучку…'
  Object.assign(status.style, { margin: '0 0 10px', fontSize: '13px', lineHeight: '1.4', color: '#d5e9ff' })

  const actions = document.createElement('div')
  Object.assign(actions.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' })
  const piper = createChatVoiceButton('Использовать Piper')
  const remove = createChatVoiceButton('Удалить образец')
  remove.hidden = true
  actions.append(piper, remove)

  const voiceSelect = document.createElement('select')
  voiceSelect.setAttribute('aria-label', 'Сохранённый образец голоса')
  Object.assign(voiceSelect.style, {
    display: 'block', width: '100%', marginTop: '10px', borderRadius: '9px', padding: '7px 9px',
    background: '#0c2c58', color: '#ffffff', border: '1px solid rgba(111, 190, 255, 0.45)'
  })

  const voiceFile = document.createElement('input')
  voiceFile.type = 'file'
  voiceFile.accept = 'audio/wav,audio/mpeg,audio/flac,audio/ogg'
  voiceFile.setAttribute('aria-label', 'Образец голоса')
  Object.assign(voiceFile.style, { display: 'block', width: '100%', marginTop: '12px', fontSize: '12px' })

  const transcript = document.createElement('textarea')
  transcript.placeholder = 'Текст образца (необязательно)'
  transcript.setAttribute('aria-label', 'Текст образца голоса')
  Object.assign(transcript.style, {
    display: 'block', boxSizing: 'border-box', width: '100%', minHeight: '64px', marginTop: '8px', borderRadius: '9px',
    padding: '8px', background: '#0c2c58', color: '#ffffff', border: '1px solid rgba(111, 190, 255, 0.45)'
  })

  const consentLabel = document.createElement('label')
  Object.assign(consentLabel.style, { display: 'flex', gap: '8px', marginTop: '10px', fontSize: '12px', lineHeight: '1.35', color: '#d5e9ff' })
  const consent = document.createElement('input')
  consent.type = 'checkbox'
  consentLabel.append(consent, document.createTextNode('Подтверждаю согласие человека на локальное использование этого образца голоса.'))

  const save = createChatVoiceButton('Сохранить и использовать голос')
  Object.assign(save.style, { marginTop: '10px', width: '100%' })

  let voices: ChatVoice[] = []
  let selectedVoiceId: string | null = null

  const setStatus = (message: string) => {
    status.textContent = message
  }

  const fillVoiceChoices = () => {
    voiceSelect.replaceChildren()
    const piperOption = document.createElement('option')
    piperOption.value = ''
    piperOption.textContent = 'Piper — обычный локальный голос'
    voiceSelect.append(piperOption)
    for (const voice of voices) {
      const option = document.createElement('option')
      option.value = voice.id
      option.textContent = `Мой голос: ${voice.name}`
      voiceSelect.append(option)
    }
    voiceSelect.value = selectedVoiceId ?? ''
    const selectedVoice = voices.find((voice) => voice.id === selectedVoiceId)
    toggle.textContent = selectedVoice ? `Голос: ${selectedVoice.name}` : 'Голос: Piper'
    remove.hidden = !selectedVoice
  }

  const refresh = async () => {
    try {
      const [settings, voiceResult] = await Promise.all([
        requestDesktopBridge({ type: 'getF5Settings' }),
        requestDesktopBridge({ type: 'getF5Voices' })
      ])
      selectedVoiceId = settings?.voiceId ?? null
      voices = voiceResult?.voices ?? []
      fillVoiceChoices()
      setStatus(selectedVoiceId
        ? 'Выбран «Мой голос». При ошибке RomaWebUI автоматически вернётся к Piper.'
        : 'Активен Piper — стандартная локальная озвучка.')
      if (voiceResult?.error && !selectedVoiceId) setStatus('Активен Piper. Мой голос можно добавить после подготовки F5-TTS.')
    } catch {
      selectedVoiceId = null
      voices = []
      fillVoiceChoices()
      setStatus('Активен Piper. Локальный модуль «Мой голос» сейчас недоступен.')
    }
  }

  const chooseVoice = async (voiceId: string | null) => {
    const result = await requestDesktopBridge({ type: 'setF5Voice', voiceId })
    if (result?.error) {
      setStatus(result.error)
      return
    }
    selectedVoiceId = result?.voiceId ?? voiceId
    fillVoiceChoices()
    setStatus(selectedVoiceId ? 'Выбран «Мой голос». Если он не ответит, RomaWebUI использует Piper.' : 'Активен Piper — стандартная локальная озвучка.')
  }

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden
    toggle.setAttribute('aria-expanded', String(!panel.hidden))
  })
  piper.addEventListener('click', () => { void chooseVoice(null) })
  voiceSelect.addEventListener('change', () => { void chooseVoice(voiceSelect.value || null) })
  remove.addEventListener('click', async () => {
    if (!selectedVoiceId) return
    const result = await requestDesktopBridge({ type: 'deleteF5Voice', voiceId: selectedVoiceId })
    if (result?.error) setStatus(result.error)
    await refresh()
  })
  save.addEventListener('click', async () => {
    const file = voiceFile.files?.item(0)
    if (!file || !consent.checked) {
      setStatus('Выберите образец и подтвердите согласие перед сохранением.')
      return
    }
    setStatus('Сохраняю образец только на этом компьютере…')
    const result = await requestDesktopBridge({
      type: 'uploadF5Voice',
      audio: await file.arrayBuffer(),
      name: file.name,
      transcript: transcript.value
    }, 45_000)
    if (result?.error || !result?.voice?.id) {
      setStatus(result?.error ?? 'Не удалось сохранить образец голоса.')
      return
    }
    voiceFile.value = ''
    transcript.value = ''
    consent.checked = false
    await chooseVoice(result.voice.id)
    await refresh()
  })

  panel.append(status, actions, voiceSelect, voiceFile, transcript, consentLabel, save)
  control.append(toggle, panel)
  host.append(control)
  void refresh()
}

const setChatComposerText = (composer: HTMLElement, text: string) => {
  composer.focus()
  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(composer), 'value')?.set
    setter?.call(composer, text)
  } else {
    document.execCommand('selectAll', false)
    document.execCommand('insertText', false, text)
  }
  composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
}

const submitVoicePrompt = async (text: string) => {
  const composer = getChatComposer()
  if (!composer) throw new Error('Не найдено поле сообщения RomaWebUI.')

  const response = waitForAssistantResponse()
  setChatComposerText(composer, text)
  // RichTextInput updates its Svelte state on the input event. Wait for that
  // render pass before submitting, otherwise the form sees an empty message.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  const chatForm = composer.closest<HTMLFormElement>('form')
  if (chatForm) {
    chatForm.requestSubmit()
  } else {
    composer.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true
    }))
  }

  const answer = await response
  if (!voiceConversationActive || !answer) return answer

  setVoiceConversationPhase('speaking')
  await requestDesktopSpeech(answer.text)
  return answer
}

const runRomaVoiceTurn = async (data: { requestId?: string; text?: string }) => {
  if (!data?.requestId || !data.text?.trim()) return

  try {
    const answer = await submitVoicePrompt(data.text)
    if (!answer?.text?.trim()) {
      throw new Error('Модель не вернула ответ. Повторите попытку.')
    }
    ipcRenderer.sendToHost('webview:event', {
      type: 'roma:voice-turn-result',
      data: { requestId: data.requestId, text: answer.text }
    })
  } catch (error) {
    ipcRenderer.sendToHost('webview:event', {
      type: 'roma:voice-turn-result',
      data: {
        requestId: data.requestId,
        error: error instanceof Error ? error.message : 'Не удалось отправить голосовой запрос.'
      }
    })
  }
}

eventCallbacks.push((data) => {
  if (data?.type === 'roma:voice-turn') void runRomaVoiceTurn(data.data)
  if (data?.type === 'roma:voice-transcribe') void runRomaVoiceTranscription(data.data)
})

const waitForAssistantResponse = () => {
  const existing = new Set(
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).map((button) => button.id).filter(Boolean)
  )

  return new Promise<{ id: string; text: string } | null>((resolve) => {
    const finish = (value: { id: string; text: string } | null) => {
      observer.disconnect()
      window.clearTimeout(timeout)
      resolve(value)
    }
    const inspect = () => {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).reverse()
      for (const button of buttons) {
        if (!isReadAloudControl(button) || existing.has(button.id)) continue
        const id = button.id || button.closest<HTMLElement>('[data-message-id], [role="listitem"]')?.dataset.messageId || ''
        const text = getAssistantTextForSpeech(button)
        if (!id || !text || lastSpokenMessageId === id) continue
        lastSpokenMessageId = id
        finish({ id, text })
        return
      }
    }
    const observer = new MutationObserver(inspect)
    const timeout = window.setTimeout(() => finish(null), 180_000)
    observer.observe(document.body, { childList: true, subtree: true })
    inspect()
  })
}

const resumeVoiceConversation = async () => {
  if (voiceConversationActive && !voiceConversationRecorder && !voiceConversationFinishing) {
    await startListening()
  }
}

const transcribeVoiceConversationAudio = async (audio: Blob) => {
  const mimeType = audio.type.split(';', 1)[0].toLowerCase()
  const extensions: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav'
  }
  const form = new FormData()
  form.append('file', audio, `voice-${Date.now()}.${extensions[mimeType] ?? 'webm'}`)
  form.append('language', 'ru')

  // This code executes inside the local Open WebUI page, so the browser session
  // and its authentication are already available. Keeping STT here avoids losing
  // a successful Whisper response in the Electron guest-to-host reply bridge.
  const token = localStorage.getItem('token') ?? ''
  const response = await fetch('/api/v1/audio/transcriptions', {
    method: 'POST',
    credentials: 'same-origin',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Не удалось распознать речь (HTTP ${response.status})${detail ? `: ${detail}` : ''}`)
  }

  return response.json()
}

const runRomaVoiceTranscription = async (data: {
  requestId?: string
  audio?: ArrayBuffer
  mimeType?: string
}) => {
  if (!data?.requestId || !data.audio || data.audio.byteLength === 0) return

  try {
    // The guest page owns the Open WebUI login session.  Sending the audio to
    // this helper keeps that session intact instead of relying on a separate
    // Electron token relay that may not exist just after startup.
    const result = await transcribeVoiceConversationAudio(
      new Blob([data.audio], { type: data.mimeType || 'audio/webm' })
    )
    const text = result?.text?.trim()
    if (!text) throw new Error('Речь не распознана. Попробуйте сказать фразу ещё раз.')

    ipcRenderer.sendToHost('webview:event', {
      type: 'roma:voice-transcribe-result',
      data: { requestId: data.requestId, text }
    })
  } catch (error) {
    ipcRenderer.sendToHost('webview:event', {
      type: 'roma:voice-transcribe-result',
      data: {
        requestId: data.requestId,
        error: error instanceof Error ? error.message : 'Не удалось распознать речь.'
      }
    })
  }
}

const finishVoiceConversationTurn = async () => {
  if (voiceConversationFinishing || !voiceConversationRecorder) return
  voiceConversationFinishing = true

  const recorder = voiceConversationRecorder
  const audioBlob = await new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(voiceConversationChunks, { type: recorder.mimeType }))
    recorder.stop()
  })

  if (voiceConversationFrame !== null) cancelAnimationFrame(voiceConversationFrame)
  voiceConversationFrame = null
  voiceConversationRecorder = null
  voiceConversationStream?.getTracks().forEach((track) => track.stop())
  voiceConversationStream = null
  voiceConversationContext?.close().catch(() => {})
  voiceConversationContext = null
  voiceConversationAnalyser = null

  if (!voiceConversationActive || audioBlob.size < 4096) {
    voiceConversationFinishing = false
    if (voiceConversationActive) void startListening()
    return
  }

  try {
    setVoiceConversationPhase('transcribing')
    const result = await transcribeVoiceConversationAudio(audioBlob)
    const text = result?.text?.trim()
    if (!text) {
      throw new Error('Whisper вернул пустой текст.')
    }

    lastVoiceTranscript = text
    setVoiceConversationPhase('thinking')
    await submitVoicePrompt(lastVoiceTranscript)
  } catch (error) {
    console.error('RomaWebUI voice conversation transcription failed:', error)
    voiceConversationActive = false
    setVoiceConversationPhase(
      'error',
      error instanceof Error ? error.message : 'Не удалось распознать речь'
    )
  } finally {
    voiceConversationFinishing = false
    void resumeVoiceConversation()
  }
}

const monitorVoiceConversationLevel = () => {
  if (!voiceConversationActive || !voiceConversationAnalyser || voiceConversationFinishing) return

  const samples = new Uint8Array(voiceConversationAnalyser.fftSize)
  voiceConversationAnalyser.getByteTimeDomainData(samples)
  const rms = Math.sqrt(
    samples.reduce((sum, sample) => sum + Math.pow((sample - 128) / 128, 2), 0) / samples.length
  )
  const now = performance.now()

  if (rms >= SILENCE_THRESHOLD) {
    if (!voiceConversationSpeechAt) voiceConversationSpeechAt = now
    voiceConversationSilenceAt = 0
  } else if (voiceConversationSpeechAt && now - voiceConversationSpeechAt >= MIN_SPEECH_DURATION_MS) {
    if (!voiceConversationSilenceAt) voiceConversationSilenceAt = now
    if (now - voiceConversationSilenceAt >= SILENCE_DURATION_MS) {
      void finishVoiceConversationTurn()
      return
    }
  }

  voiceConversationFrame = requestAnimationFrame(monitorVoiceConversationLevel)
}

const startListening = async () => {
  if (!voiceConversationActive || voiceConversationRecorder || voiceConversationFinishing) return

  try {
    setVoiceConversationPhase('listening')
    voiceConversationStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (!voiceConversationActive) {
      resetVoiceConversationAudio()
      return
    }

    voiceConversationContext = new AudioContext()
    voiceConversationAnalyser = voiceConversationContext.createAnalyser()
    voiceConversationAnalyser.fftSize = 1024
    voiceConversationContext.createMediaStreamSource(voiceConversationStream).connect(voiceConversationAnalyser)

    voiceConversationChunks = []
    voiceConversationRecorder = new MediaRecorder(voiceConversationStream, {
      mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
    })
    voiceConversationRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) voiceConversationChunks.push(event.data)
    }
    voiceConversationRecorder.start(250)
    monitorVoiceConversationLevel()
  } catch (error) {
    console.error('RomaWebUI microphone failed:', error)
    voiceConversationActive = false
    setVoiceConversationPhase('error', 'Микрофон недоступен')
  }
}

const toggleVoiceConversation = async () => {
  if (voiceConversationActive) {
    stopVoiceConversation()
    return
  }

  voiceConversationActive = true
  await startListening()
}

const isVoiceConversationControl = (button: HTMLButtonElement) => {
  const label = [button.getAttribute('aria-label'), button.getAttribute('title'), button.textContent]
    .filter(Boolean)
    .join(' ')
  return /voice mode|talk to model|голосовой режим|разговор/i.test(label)
}

const attachVoiceConversationControls = () => {
  if (!isLocalRomaWebUi()) return

  document.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button')
    if (!button || !isVoiceConversationControl(button)) return

    event.preventDefault()
    event.stopImmediatePropagation()
    void toggleVoiceConversation()
  }, true)

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && voiceConversationActive) stopVoiceConversation()
  }, true)
}

const FIXED_QWEN_MODEL_NAMES = new Set(['qwen', 'qwen3.5', 'qwen3.5:latest'])

const markFixedQwenModelControls = () => {
  if (!isLocalRomaWebUi()) return

  for (const button of document.querySelectorAll('button')) {
    const label = button.textContent?.trim().toLowerCase()
    if (label && FIXED_QWEN_MODEL_NAMES.has(label)) {
      button.setAttribute('data-roma-fixed-model-control', '')
      button.setAttribute('aria-label', 'Qwen')
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  relayLocalAuthToken()
  window.setInterval(relayLocalAuthToken, 1_000)
  applyRomaBrand()
  replaceUpstreamOpenWebUiBranding()
  attachLocalSpeechControls()
  attachVoiceConversationControls()
  // The embedded app can update <title> during client-side navigation.
  // Keep the native product name stable without modifying its functionality.
  new MutationObserver(applyRomaBrand).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true
  })
  const applyLocalRomaUi = () => {
    replaceUpstreamOpenWebUiBranding()
    markFixedQwenModelControls()
    attachChatVisionControl()
    attachChatVoiceSettings()
  }
  applyLocalRomaUi()
  new MutationObserver(applyLocalRomaUi).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  })
})

const applyLocalBlueTheme = async (): Promise<string> => {
  if (!localBlueThemeKey) {
    localBlueThemeKey = await webFrame.insertCSS(getLocalBlueThemeCss())
  }

  return localBlueThemeKey
}

const applyFixedQwenModelUi = async (): Promise<string> => {
  markFixedQwenModelControls()
  if (!fixedQwenModelKey) {
    fixedQwenModelKey = await webFrame.insertCSS(getFixedQwenModelCss())
  }

  return fixedQwenModelKey
}

const applyRomaBrandingUi = (): void => {
  replaceUpstreamOpenWebUiBranding()
}

// Embedder → Guest (push events from desktop)
ipcRenderer.on('desktop:event', (_event, data) => {
  eventCallbacks.forEach((cb) => cb(data))
})

// ─── Theme Sync: Open WebUI → Desktop ───────────────────
// Open WebUI calls window.applyTheme() after every theme change.
// We inject this hook so the desktop shell can mirror the theme.
contextBridge.exposeInMainWorld('applyTheme', () => {
  const theme = localStorage.getItem('theme') ?? 'system'
  ipcRenderer.sendToHost('webview:event', { type: 'theme:update', data: { theme } })
})

// Expose to the Open WebUI page via contextBridge (secure, unforgeable)
contextBridge.exposeInMainWorld('electronAPI', {
  // Push events: desktop → Open WebUI
  onEvent: (callback: EventCallback): void => {
    eventCallbacks.push(callback)
  },

  // Request/Response: Open WebUI → desktop
  send: (data: any): Promise<any> => {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2)
      const handler = (_event: any, response: any) => {
        if (response?._responseId === id) {
          ipcRenderer.removeListener('desktop:response', handler)
          resolve(response.data)
        }
      }
      ipcRenderer.on('desktop:response', handler)
      ipcRenderer.sendToHost('webview:send', { ...data, _requestId: id })
    })
  },

  // Navigation: Open WebUI → desktop
  load: (page: string): void => {
    ipcRenderer.sendToHost('webview:load', page)
  },

  // Visual theme and fixed model: desktop → locally hosted Open WebUI only
  applyLocalBlueTheme,
  applyFixedQwenModelUi,
  applyRomaBrandingUi
})
