<script lang="ts">
  import { onDestroy } from 'svelte'

  type Phase = 'ready' | 'listening' | 'thinking' | 'speaking' | 'error'

  let phase = $state<Phase>('ready')
  let message = $state('Нажмите круг, скажите вопрос и нажмите круг ещё раз.')
  let level = $state(0)
  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let chunks: Blob[] = []
  let audioContext: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let microphone: MediaStreamAudioSourceNode | null = null
  let animation = 0
  let pulseStarted = 0

  const supported = Boolean(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined')

  function recorderMimeType() {
    for (const candidate of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm']) {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate
    }
    return ''
  }

  function stopMeter(stopTracks = true) {
    if (animation) cancelAnimationFrame(animation)
    animation = 0
    level = 0
    microphone?.disconnect()
    microphone = null
    analyser?.disconnect()
    analyser = null
    audioContext?.close().catch(() => undefined)
    audioContext = null
    if (stopTracks) {
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
    }
  }

  function startMeter(media: MediaStream) {
    stream = media
    try {
      const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextConstructor) return
      audioContext = new AudioContextConstructor()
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
    } catch {
      // Recording still works when an embedded browser does not expose AudioContext.
    }
  }

  function startOutputPulse() {
    pulseStarted = performance.now()
    const tick = (now: number) => {
      if (phase !== 'speaking') return
      level = 0.25 + (Math.sin((now - pulseStarted) / 90) + 1) * 0.17
      animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
  }

  function arrayBufferToBase64(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    }
    return btoa(binary)
  }

  function audioBufferToWav(audio: AudioBuffer) {
    const channelCount = Math.max(1, audio.numberOfChannels)
    const frameCount = audio.length
    const dataSize = frameCount * channelCount * 2
    const output = new ArrayBuffer(44 + dataSize)
    const view = new DataView(output)
    const writeText = (offset: number, value: string) => {
      for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index))
    }
    writeText(0, 'RIFF')
    view.setUint32(4, 36 + dataSize, true)
    writeText(8, 'WAVE')
    writeText(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, channelCount, true)
    view.setUint32(24, audio.sampleRate, true)
    view.setUint32(28, audio.sampleRate * channelCount * 2, true)
    view.setUint16(32, channelCount * 2, true)
    view.setUint16(34, 16, true)
    writeText(36, 'data')
    view.setUint32(40, dataSize, true)
    let offset = 44
    for (let frame = 0; frame < frameCount; frame += 1) {
      for (let channel = 0; channel < channelCount; channel += 1) {
        const sample = Math.max(-1, Math.min(1, audio.getChannelData(channel)[frame] ?? 0))
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
        offset += 2
      }
    }
    return new Blob([output], { type: 'audio/wav' })
  }

  async function normaliseAudio(audio: Blob) {
    if (audio.type.toLowerCase().startsWith('audio/wav')) return audio
    const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextConstructor) return audio
    const context = new AudioContextConstructor()
    try {
      return audioBufferToWav(await context.decodeAudioData(await audio.arrayBuffer()))
    } finally {
      await context.close().catch(() => undefined)
    }
  }

  let playback: AudioContext | null = null
  let disposed = false

  async function speak(answer: string) {
    if (disposed || !playback) return
    const context = playback
    message = 'Готовлю озвучку…'
    const response = await fetch('/api/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: answer })
    })
    const payload = await response.json()
    if (!response.ok) throw new Error(payload.error ?? 'Не удалось подготовить звук.')
    const bytes = Uint8Array.from(atob(payload.audioBase64), c => c.charCodeAt(0))
    const source = context.createBufferSource()
    source.buffer = await context.decodeAudioData(bytes.buffer)
    if (disposed) return
    source.connect(context.destination)
    source.onended = () => {
      phase = 'ready'
      message = 'Готово. Нажмите круг, чтобы продолжить разговор.'
      stopMeter()
    }
    source.start()
    phase = 'speaking'
    message = 'Отвечаю голосом…'
    startOutputPulse()
  }

  async function ask(text: string) {
    phase = 'thinking'
    message = 'Модель готовит голосовой ответ…'
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: true, messages: [{ role: 'user', content: text }] })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Чат с локальной моделью недоступен.')
      if (!payload.answer) throw new Error('Модель вернула пустой ответ.')
      await speak(payload.answer)
    } catch (error) {
      phase = 'error'
      message = error instanceof Error ? error.message : 'Не удалось получить ответ модели.'
      stopMeter()
    }
  }

  async function transcribe(audio: Blob) {
    phase = 'thinking'
    message = 'Распознаю запись на русском…'
    try {
      const wav = await normaliseAudio(audio).catch(() => audio)
      const response = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'voice.wav',
          mimeType: wav.type,
          dataBase64: arrayBufferToBase64(await wav.arrayBuffer())
        })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Локальное распознавание речи недоступно.')
      const text = String(payload.text ?? '').trim()
      if (!text) throw new Error('Пустой ответ распознавания. Попробуйте сказать громче.')
      await ask(text)
    } catch (error) {
      phase = 'error'
      message = error instanceof Error ? error.message : 'Не удалось распознать речь.'
      stopMeter()
    }
  }

  async function startConversation() {
    if (!supported) {
      phase = 'error'
      message = 'Браузер не даёт доступ к микрофону. Разрешите микрофон для localhost:8095 или откройте Chrome/Edge.'
      return
    }
    if (phase === 'listening') {
      recorder?.stop()
      return
    }
    if (phase === 'thinking' || phase === 'speaking') return
    try {
      phase = 'thinking'
      message = 'Подключаю микрофон…'
      playback ??= new AudioContext()
      await playback.resume()
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (disposed) {
        media.getTracks().forEach(track => track.stop())
        return
      }
      stream = media
      const mimeType = recorderMimeType()
      recorder = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media)
      chunks = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = () => {
        phase = 'error'
        message = 'Браузер остановил запись микрофона.'
        stopMeter()
      }
      recorder.onstop = () => {
        const recordingBlob = new Blob(chunks, { type: recorder?.mimeType || mimeType || 'audio/webm' })
        stopMeter()
        recorder = null
        chunks = []
        if (recordingBlob.size) void transcribe(recordingBlob)
        else {
          phase = 'error'
          message = 'Запись получилась пустой. Попробуйте ещё раз.'
        }
      }
      recorder.start(250)
      phase = 'listening'
      message = 'Слушаю… нажмите круг ещё раз, когда закончите вопрос.'
      startMeter(media)
    } catch (error) {
      stopMeter()
      phase = 'error'
      message = error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Разрешите доступ к микрофону для этой страницы.'
        : 'Не удалось запустить микрофон. Проверьте устройство и разрешения Windows.'
    }
  }

  onDestroy(() => {
    disposed = true
    void playback?.close()
    if (recorder) recorder.onstop = null
    if (recorder?.state === 'recording') recorder.stop()
    stopMeter()
  })
</script>

<section class="workspace voice-workspace">
  <header>
    <span class="eyebrow">ROMAAI · ЛАБОРАТОРНАЯ РАБОТА</span>
    <h1>Voice</h1>
    <p>Голосовой чат без текстового поля: запись отправляется в локальное русское распознавание, ответ озвучивает Piper.</p>
  </header>
  <button class:active={phase === 'listening' || phase === 'speaking'} class="voice-orb" aria-label="Начать или остановить голосовой разговор" onclick={startConversation}>
    <span style={`transform: scale(${1 + level * 0.32})`}></span>
  </button>
  <p class="status" aria-live="polite">{message}</p>
  <p class="hint">{supported ? 'Русский язык · запись MediaRecorder · Whisper · Piper' : 'Нужен доступ браузера к микрофону'}</p>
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
