export type VoiceTurnRequest = {
  requestId: string
  text: string
}

export type VoiceTurnResult = {
  requestId: string
  text?: string
  error?: string
}

export type VoiceTurnOptions = {
  signal?: AbortSignal
}

export type VoiceTranscriptionRequest = {
  requestId: string
  audio: ArrayBuffer
  mimeType: string
}

export type VoiceTranscriptionResult = {
  requestId: string
  text?: string
  error?: string
}

const REQUEST_EVENT = 'roma:voice-turn'
const RESULT_EVENT = 'roma:voice-turn-result'
const TRANSCRIPTION_REQUEST_EVENT = 'roma:voice-transcribe'
const TRANSCRIPTION_RESULT_EVENT = 'roma:voice-transcribe-result'
const REQUEST_TIMEOUT_MS = 180_000
const TRANSCRIPTION_TIMEOUT_MS = 90_000

const createRequestId = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)

export const requestVoiceTurn = (text: string, options: VoiceTurnOptions = {}): Promise<{ text: string }> => {
  const requestId = createRequestId()

  return new Promise((resolve, reject) => {
    let timeout: number | null = null
    const onResult = (event: Event) => {
      const result = (event as CustomEvent<VoiceTurnResult>).detail
      if (!result || result.requestId !== requestId) return
      cleanup()
      if (result.error) {
        reject(new Error(result.error))
        return
      }
      if (!result.text?.trim()) {
        reject(new Error('Модель не вернула ответ.'))
        return
      }
      resolve({ text: result.text })
    }

    const onAbort = () => {
      cleanup()
      reject(new DOMException('Голосовой запрос отменён.', 'AbortError'))
    }

    const cleanup = () => {
      if (timeout !== null) window.clearTimeout(timeout)
      window.removeEventListener(RESULT_EVENT, onResult)
      options.signal?.removeEventListener('abort', onAbort)
    }

    if (options.signal?.aborted) {
      onAbort()
      return
    }

    timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('Чат пока не ответил. Повторите попытку.'))
    }, REQUEST_TIMEOUT_MS)

    window.addEventListener(RESULT_EVENT, onResult)
    options.signal?.addEventListener('abort', onAbort, { once: true })
    window.dispatchEvent(new CustomEvent<VoiceTurnRequest>(REQUEST_EVENT, { detail: { requestId, text } }))
  })
}

export const bindVoiceTurnWebview = (send: (request: VoiceTurnRequest) => void) => {
  const forward = (event: Event) => {
    const request = (event as CustomEvent<VoiceTurnRequest>).detail
    if (request?.requestId && request.text?.trim()) send(request)
  }

  window.addEventListener(REQUEST_EVENT, forward)
  return () => window.removeEventListener(REQUEST_EVENT, forward)
}

export const resolveVoiceTurn = (result: VoiceTurnResult) => {
  window.dispatchEvent(new CustomEvent<VoiceTurnResult>(RESULT_EVENT, { detail: result }))
}

export const requestVoiceTranscription = (
  audio: ArrayBuffer,
  mimeType: string,
  options: VoiceTurnOptions = {}
): Promise<{ text: string }> => {
  const requestId = createRequestId()

  return new Promise((resolve, reject) => {
    let timeout: number | null = null
    const onResult = (event: Event) => {
      const result = (event as CustomEvent<VoiceTranscriptionResult>).detail
      if (!result || result.requestId !== requestId) return
      cleanup()
      if (result.error) {
        reject(new Error(result.error))
        return
      }
      if (!result.text?.trim()) {
        reject(new Error('Речь не распознана. Повторите попытку.'))
        return
      }
      resolve({ text: result.text })
    }

    const onAbort = () => {
      cleanup()
      reject(new DOMException('Распознавание речи отменено.', 'AbortError'))
    }

    const cleanup = () => {
      if (timeout !== null) window.clearTimeout(timeout)
      window.removeEventListener(TRANSCRIPTION_RESULT_EVENT, onResult)
      options.signal?.removeEventListener('abort', onAbort)
    }

    if (options.signal?.aborted) {
      onAbort()
      return
    }

    timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('Распознавание речи не ответило вовремя. Повторите попытку.'))
    }, TRANSCRIPTION_TIMEOUT_MS)

    window.addEventListener(TRANSCRIPTION_RESULT_EVENT, onResult)
    options.signal?.addEventListener('abort', onAbort, { once: true })
    window.dispatchEvent(new CustomEvent<VoiceTranscriptionRequest>(TRANSCRIPTION_REQUEST_EVENT, {
      detail: { requestId, audio, mimeType }
    }))
  })
}

export const bindVoiceTranscriptionWebview = (send: (request: VoiceTranscriptionRequest) => void) => {
  const forward = (event: Event) => {
    const request = (event as CustomEvent<VoiceTranscriptionRequest>).detail
    if (request?.requestId && request.audio?.byteLength > 0 && request.mimeType) send(request)
  }

  window.addEventListener(TRANSCRIPTION_REQUEST_EVENT, forward)
  return () => window.removeEventListener(TRANSCRIPTION_REQUEST_EVENT, forward)
}

export const resolveVoiceTranscription = (result: VoiceTranscriptionResult) => {
  window.dispatchEvent(new CustomEvent<VoiceTranscriptionResult>(TRANSCRIPTION_RESULT_EVENT, { detail: result }))
}
