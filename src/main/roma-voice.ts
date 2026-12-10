export type VoiceMessage = { role: 'user' | 'assistant'; content: string }

export function localVoiceOrigin(url: string): string {
  const address = new URL(url)
  if (
    address.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) ||
    address.username || address.password
  ) {
    throw new Error('Для Voice нужен локальный сервер RomaWebUI.')
  }
  return address.origin
}

export async function signInForLocalVoice(url: string): Promise<string> {
  const response = await fetch(`${localVoiceOrigin(url)}/api/v1/auths/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@localhost', password: 'admin' }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000)
  })
  const session = response.ok ? await response.json() : null
  if (typeof session?.token !== 'string' || !session.token) {
    throw new Error('Не удалось открыть локальную сессию Voice.')
  }
  return session.token
}

export async function requestLocalVoiceReply(url: string, input: unknown): Promise<{ text: string }> {
  if (!Array.isArray(input) || input.length < 1 || input.length > 9) {
    throw new Error('Пустой или слишком длинный голосовой запрос.')
  }
  const messages = input.map((message, index): VoiceMessage => {
    const role = index % 2 === 0 ? 'user' : 'assistant'
    if (message?.role !== role || typeof message.content !== 'string' ||
        !message.content.trim() || message.content.length > 8_000) {
      throw new Error('Некорректный голосовой запрос.')
    }
    return { role, content: message.content.trim() }
  })
  if (messages.at(-1)?.role !== 'user') throw new Error('Нет нового голосового запроса.')

  const origin = localVoiceOrigin(url)
  const token = await signInForLocalVoice(origin)
  const response = await fetch(`${origin}/api/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'Qwen', messages, stream: false, max_tokens: 320 }),
    redirect: 'error',
    signal: AbortSignal.timeout(180_000)
  })
  if (!response.ok) throw new Error(`Локальный Qwen не ответил (HTTP ${response.status}).`)
  const answer = await response.json()
  const text = answer.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('Модель вернула пустой голосовой ответ.')
  return { text: text.trim() }
}
