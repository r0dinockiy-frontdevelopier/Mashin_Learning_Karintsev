<script lang="ts">
  type Phase = 'ready' | 'listening' | 'thinking' | 'speaking' | 'error'
  type Recognition = {
    lang: string
    continuous: boolean
    interimResults: boolean
    onstart: () => void
    onend: () => void
    onerror: (event: { error?: string }) => void
    onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
    start: () => void
    stop: () => void
  }

  let phase = $state<Phase>('ready')
  let message = $state('Нажмите круг и задайте вопрос по-русски.')
  let level = $state(0)
  let recognition: Recognition | null = null
  let audioContext: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let microphone: MediaStreamAudioSourceNode | null = null
  let stream: MediaStream | null = null
  let animation = 0

  const browserWindow = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  const supported = Boolean(browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition)

  function stopMeter() {
    if (animation) cancelAnimationFrame(animation)
    animation = 0
    level = 0
    microphone?.disconnect()
    microphone = null
    analyser?.disconnect()
    analyser = null
    audioContext?.close().catch(() => undefined)
    audioContext = null
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
  }

  function startMeter() {
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((media) => {
      stream = media
      audioContext = new AudioContext()
      analyser = audioContext.createAnalyser()
      analyser.fftSize = 256
      microphone = audioContext.createMediaStreamSource(media)
      microphone.connect(analyser)
      const values = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => {
        if (!analyser) return
        analyser.getByteFrequencyData(values)
        level = Math.min(1, values.reduce((sum, value) => sum + value, 0) / values.length / 128)
        animation = requestAnimationFrame(tick)
      }
      tick()
    }).catch(() => undefined)
  }

  function speak(answer: string) {
    const utterance = new SpeechSynthesisUtterance(answer)
    utterance.lang = 'ru-RU'
    utterance.onstart = () => (phase = 'speaking')
    utterance.onend = () => {
      phase = 'ready'
      message = 'Готово. Нажмите круг, чтобы продолжить разговор.'
      stopMeter()
    }
    speechSynthesis.cancel()
    speechSynthesis.speak(utterance)
    startMeter()
  }

  async function ask(text: string) {
    phase = 'thinking'
    message = 'Модель готовит голосовой ответ…'
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: text }] })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Чат с локальной моделью недоступен.')
      speak(payload.answer)
    } catch (error) {
      phase = 'error'
      message = error instanceof Error ? error.message : 'Не удалось получить ответ модели.'
      stopMeter()
    }
  }

  function startConversation() {
    if (!supported) {
      phase = 'error'
      message = 'В этом браузере нет распознавания речи. Откройте страницу в Chrome или Edge.'
      return
    }
    if (phase === 'listening') {
      recognition?.stop()
      return
    }
    const Constructor = browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition
    if (!Constructor) return
    recognition = new Constructor()
    recognition.lang = 'ru-RU'
    recognition.continuous = false
    recognition.interimResults = false
    recognition.onstart = () => {
      phase = 'listening'
      message = 'Слушаю… говорите естественно, затем просто замолчите.'
      startMeter()
    }
    recognition.onresult = (event) => {
      const text = Array.from(event.results).map((result) => result[0]?.transcript ?? '').join(' ').trim()
      stopMeter()
      if (text) void ask(text)
      else {
        phase = 'error'
        message = 'Не удалось распознать речь. Попробуйте ещё раз.'
      }
    }
    recognition.onerror = (event) => {
      phase = 'error'
      message = event.error === 'not-allowed' ? 'Разрешите доступ к микрофону для этой страницы.' : 'Не удалось распознать речь.'
      stopMeter()
    }
    recognition.onend = () => {
      if (phase === 'listening') {
        phase = 'ready'
        message = 'Нажмите круг и задайте вопрос по-русски.'
        stopMeter()
      }
    }
    recognition.start()
  }
</script>

<section class="workspace voice-workspace">
  <header>
    <span class="eyebrow">ROMAAI · ЛАБОРАТОРНАЯ РАБОТА</span>
    <h1>Voice</h1>
    <p>Голосовой чат прямо в браузере: распознавание и озвучивание ответа происходят без текстового поля.</p>
  </header>
  <button class:active={phase === 'listening' || phase === 'speaking'} class="voice-orb" aria-label="Начать голосовой разговор" onclick={startConversation}>
    <span style={`transform: scale(${1 + level * 0.32})`}></span>
  </button>
  <p class="status" aria-live="polite">{message}</p>
  <p class="hint">{supported ? 'Русский язык · микрофон браузера · SpeechSynthesis' : 'Нужен Chrome или Edge с поддержкой Speech Recognition'}</p>
</section>

<style>
  .workspace { min-height: 100dvh; padding: clamp(24px, 5vw, 72px); background: #0d121c; color: #e4e9f2; text-align: center; }
  header { max-width: 720px; margin: 0 auto; }
  .eyebrow { color: #58a6ff; font-size: 12px; letter-spacing: .24em; }
  h1 { margin: 14px 0 8px; font-size: clamp(36px, 5vw, 56px); }
  header p { color: #a7b5cf; line-height: 1.6; }
  .voice-orb { position: relative; display: grid; place-items: center; width: min(42vw, 290px); aspect-ratio: 1; margin: 56px auto 28px; border: 1px solid #6bafff; border-radius: 50%; background: radial-gradient(circle at 45% 35%, #4f4db4, #410a70 65%, #25103e); box-shadow: 0 0 55px rgba(67, 117, 255, .22); cursor: pointer; }
  .voice-orb.active { box-shadow: 0 0 75px rgba(87, 128, 255, .55); }
  .voice-orb span { width: 52px; height: 52px; border: 4px solid white; border-radius: 50%; transition: transform .08s ease-out; }
  .status { display: inline-block; max-width: 680px; padding: 12px 20px; border: 1px solid #3475ce; border-radius: 999px; background: #102b5d; color: #dceaff; }
  .hint { color: #8296b8; font-size: 13px; }
</style>
