<script lang="ts">
  import { onDestroy, onMount } from 'svelte'

  type Voice = { id: string; name: string; durationSeconds?: number }
  type F5State = { ready?: boolean; available?: boolean; installed?: boolean; device?: string; error?: string }
  type VoicePhase = 'ready' | 'listening' | 'thinking' | 'speaking' | 'error'

  const SILENCE_THRESHOLD = 0.018
  const SILENCE_DURATION_MS = 1200
  const MIN_SPEECH_DURATION_MS = 350
  const NO_SPEECH_TIMEOUT_MS = 7000
  const SAMPLE_MIN_DURATION_MS = 5_000
  const SAMPLE_MAX_DURATION_MS = 30_000

  let phase = $state<VoicePhase>('ready')
  let message = $state('Нажмите на круг и задайте вопрос голосом.')
  let level = $state(0)
  let f5State = $state<F5State>({})
  let voices = $state<Voice[]>([])
  let voiceId = $state<string | null>(null)
  let settingsOpen = $state(false)
  let sampleFile = $state<File | null>(null)
  let sampleInput = $state<HTMLInputElement>()
  let sampleRecorder: MediaRecorder | null = null
  let sampleStream: MediaStream | null = null
  let sampleChunks: Blob[] = []
  let sampleStartedAt = 0
  let sampleStopTimer: number | null = null
  let sampleElapsedTimer: number | null = null
  let sampleRecording = $state(false)
  let sampleElapsedSeconds = $state(0)
  let samplePreviewUrl = $state<string | null>(null)
  let samplePreviewAudio = $state<HTMLAudioElement>()
  let consent = $state(false)
  let installing = $state(false)
  let uploading = $state(false)

  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  let inputContext: AudioContext | null = null
  let inputAnalyser: AnalyserNode | null = null
  let outputContext: AudioContext | null = null
  let outputAnalyser: AnalyserNode | null = null
  let activeAudio: HTMLAudioElement | null = null
  let activeAudioUrl: string | null = null
  let frame: number | null = null
  let chunks: Blob[] = []
  let heardSpeechAt = 0
  let speechStartedAt = 0
  let speechDurationMs = 0
  let silenceStartedAt = 0
  let noSpeechTimeout: number | null = null
  let finishing = false
  let destroyed = false
  let turnId = 0
  let turnController: AbortController | null = null
  let conversation: { role: 'user' | 'assistant'; content: string }[] = []

  const setPhase = (next: VoicePhase, nextMessage: string) => {
    phase = next
    message = nextMessage
  }

  const stopLevelMonitor = () => {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    level = 0
  }

  const clearNoSpeechTimeout = () => {
    if (noSpeechTimeout !== null) window.clearTimeout(noSpeechTimeout)
    noSpeechTimeout = null
  }

  const clearSamplePreview = () => {
    samplePreviewAudio?.pause()
    if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl)
    samplePreviewUrl = null
  }

  const clearSampleStopTimer = () => {
    if (sampleStopTimer !== null) window.clearTimeout(sampleStopTimer)
    sampleStopTimer = null
    if (sampleElapsedTimer !== null) window.clearInterval(sampleElapsedTimer)
    sampleElapsedTimer = null
    sampleElapsedSeconds = 0
  }

  const getSampleRecorderMimeType = () => [
    'audio/ogg;codecs=opus',
    'audio/webm;codecs=opus',
    'audio/webm'
  ].find((mimeType) => MediaRecorder.isTypeSupported(mimeType))

  const audioBufferToWav = (audio: AudioBuffer) => {
    const channelCount = Math.max(1, audio.numberOfChannels)
    const frameCount = audio.length
    const bytesPerSample = 2
    const dataSize = frameCount * channelCount * bytesPerSample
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
    view.setUint32(28, audio.sampleRate * channelCount * bytesPerSample, true)
    view.setUint16(32, channelCount * bytesPerSample, true)
    view.setUint16(34, 16, true)
    writeText(36, 'data')
    view.setUint32(40, dataSize, true)

    let offset = 44
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      for (let channelIndex = 0; channelIndex < channelCount; channelIndex += 1) {
        const sample = Math.max(-1, Math.min(1, audio.getChannelData(channelIndex)[frameIndex] ?? 0))
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
        offset += bytesPerSample
      }
    }
    return new Blob([output], { type: 'audio/wav' })
  }

  const normaliseSampleAudio = async (audio: Blob) => {
    const mimeType = audio.type.split(';', 1)[0].toLowerCase()
    if (mimeType !== 'audio/webm') {
      return {
        audio,
        mimeType: mimeType || 'audio/ogg',
        extension: mimeType === 'audio/ogg' ? 'ogg' : 'wav'
      }
    }

    const context = new AudioContext()
    try {
      const decoded = await context.decodeAudioData(await audio.arrayBuffer())
      return { audio: audioBufferToWav(decoded), mimeType: 'audio/wav', extension: 'wav' }
    } finally {
      await context.close().catch(() => {})
    }
  }

  const stopInput = () => {
    stopLevelMonitor()
    clearNoSpeechTimeout()
    if (recorder?.state === 'recording') {
      recorder.onstop = null
      recorder.stop()
    }
    recorder = null
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    inputContext?.close().catch(() => {})
    inputContext = null
    inputAnalyser = null
    heardSpeechAt = 0
    speechStartedAt = 0
    speechDurationMs = 0
    silenceStartedAt = 0
  }

  const stopOutput = () => {
    activeAudio?.pause()
    activeAudio = null
    if (activeAudioUrl) URL.revokeObjectURL(activeAudioUrl)
    activeAudioUrl = null
    outputContext?.close().catch(() => {})
    outputContext = null
    outputAnalyser = null
    stopLevelMonitor()
  }

  const readLevel = (analyser: AnalyserNode) => {
    const samples = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(samples)
    return Math.sqrt(samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / samples.length)
  }

  const monitorInput = () => {
    if (!inputAnalyser || phase !== 'listening' || finishing) return
    const nextLevel = readLevel(inputAnalyser)
    level = Math.min(1, nextLevel * 9)
    const now = performance.now()

    if (nextLevel >= SILENCE_THRESHOLD) {
      if (!heardSpeechAt) heardSpeechAt = now
      if (!speechStartedAt) speechStartedAt = now
      silenceStartedAt = 0
    } else {
      if (speechStartedAt) {
        speechDurationMs += now - speechStartedAt
        speechStartedAt = 0
      }
      if (speechDurationMs < MIN_SPEECH_DURATION_MS) {
        frame = requestAnimationFrame(monitorInput)
        return
      }
      if (!silenceStartedAt) silenceStartedAt = now
      if (now - silenceStartedAt >= SILENCE_DURATION_MS) {
        void finishRecording()
        return
      }
    }

    frame = requestAnimationFrame(monitorInput)
  }

  const monitorOutput = () => {
    if (!outputAnalyser || phase !== 'speaking') return
    level = Math.min(1, readLevel(outputAnalyser) * 9)
    frame = requestAnimationFrame(monitorOutput)
  }

  const recorderBlob = () => new Promise<Blob>((resolve) => {
    const currentRecorder = recorder
    if (!currentRecorder || currentRecorder.state === 'inactive') {
      resolve(new Blob())
      return
    }
    currentRecorder.onstop = () => resolve(new Blob(chunks, { type: currentRecorder.mimeType || 'audio/webm' }))
    currentRecorder.stop()
  })

  const refreshVoices = async () => {
    try {
      f5State = await window.electronAPI.getF5Status?.() ?? { ready: false }
      const settings = await window.electronAPI.getF5Settings?.()
      const result = await window.electronAPI.getF5Voices?.()
      voiceId = settings?.voiceId ?? null
      voices = result?.voices ?? []
    } catch {
      f5State = { ready: false, error: 'Личный голос пока недоступен.' }
      voices = []
      voiceId = null
    }
  }

  const installF5 = async () => {
    installing = true
    message = 'Подготавливаю локальный голосовой модуль…'
    try {
      const prepared = await window.electronAPI.installF5?.() ?? { ready: false }
      await refreshVoices()
      message = f5State.ready ? 'Личный голос готов. Добавьте образец, если хотите.' : prepared.error ?? 'Не удалось подготовить личный голос.'
    } finally {
      installing = false
    }
  }

  const chooseVoice = async (nextVoiceId: string | null) => {
    const result = await window.electronAPI.setF5Voice?.(nextVoiceId)
    if (result?.error) {
      message = result.error
      return false
    }
    voiceId = result?.voiceId ?? nextVoiceId
    return true
  }

  const uploadSample = async () => {
    if (!sampleFile || !consent) {
      message = 'Выберите образец и подтвердите согласие на его локальное использование.'
      return
    }
    const file = sampleFile
    uploading = true
    try {
      const audio = await file.arrayBuffer()
      const name = file.name
      const mimeType = file.type || {
        wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg'
      }[name.split('.').at(-1)?.toLowerCase() ?? '']
      const transcript = await window.electronAPI.transcribeLocalVoice(audio, undefined, mimeType).catch(() => null)
      if (destroyed) return
      const result = await window.electronAPI.uploadF5Voice?.(
        audio,
        name,
        transcript?.text?.trim() ?? ''
      )
      if (result?.error || !result?.voice?.id) {
        message = result?.error ?? 'Не удалось сохранить образец голоса.'
        return
      }
      sampleFile = null
      clearSamplePreview()
      consent = false
      const chosen = await chooseVoice(result.voice.id)
      await refreshVoices()
      if (chosen) message = 'Личный голос сохранён и выбран для ответов.'
    } finally {
      uploading = false
    }
  }

  const selectSampleFile = (event: Event) => {
    clearSamplePreview()
    sampleFile = (event.currentTarget as HTMLInputElement).files?.item(0) ?? null
  }

  const stopSampleRecording = async (discard = false) => {
    const currentRecorder = sampleRecorder
    if (!currentRecorder) return

    clearSampleStopTimer()
    sampleRecorder = null
    const currentStream = sampleStream
    sampleStream = null
    const durationMs = Date.now() - sampleStartedAt
    const audio = await new Promise<Blob>((resolve) => {
      currentRecorder.onstop = () => resolve(new Blob(sampleChunks, { type: currentRecorder.mimeType || 'audio/ogg' }))
      currentRecorder.stop()
    })
    currentStream?.getTracks().forEach((track) => track.stop())
    sampleRecording = false
    sampleChunks = []

    if (discard || destroyed) return
    if (durationMs < SAMPLE_MIN_DURATION_MS) {
      message = 'Образец слишком короткий. Запишите не менее 5 секунд речи.'
      return
    }
    if (!audio.size) {
      message = 'Не удалось записать образец. Проверьте микрофон и повторите попытку.'
      return
    }

    let normalised: { audio: Blob; mimeType: string; extension: string }
    try {
      normalised = await normaliseSampleAudio(audio)
    } catch {
      message = 'Не удалось подготовить записанный образец. Попробуйте ещё раз или выберите WAV, MP3, FLAC либо OGG.'
      return
    }

    clearSamplePreview()
    sampleFile = new File([normalised.audio], `my-voice-${Date.now()}.${normalised.extension}`, { type: normalised.mimeType })
    samplePreviewUrl = URL.createObjectURL(normalised.audio)
    message = durationMs >= SAMPLE_MAX_DURATION_MS
      ? 'Запись остановлена через 30 секунд. Прослушайте образец и сохраните его.'
      : 'Образец записан. Прослушайте его и сохраните, если всё звучит хорошо.'
  }

  const startSampleRecording = async () => {
    if (sampleRecording) return
    const recorderMimeType = getSampleRecorderMimeType()
    if (!recorderMimeType) {
      message = 'Запись звука не поддерживается. Выберите готовый аудиофайл.'
      return
    }

    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const nextRecorder = new MediaRecorder(nextStream, { mimeType: recorderMimeType })
      sampleStream = nextStream
      sampleRecorder = nextRecorder
      sampleChunks = []
      sampleStartedAt = Date.now()
      sampleElapsedSeconds = 0
      nextRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) sampleChunks.push(event.data)
      }
      nextRecorder.start(250)
      sampleRecording = true
      message = 'Записываю образец. Говорите спокойно 5–30 секунд, затем нажмите «Остановить запись». '
      sampleElapsedTimer = window.setInterval(() => {
        sampleElapsedSeconds = Math.min(30, Math.floor((Date.now() - sampleStartedAt) / 1_000))
      }, 250)
      sampleStopTimer = window.setTimeout(() => void stopSampleRecording(), SAMPLE_MAX_DURATION_MS)
    } catch {
      sampleStream?.getTracks().forEach((track) => track.stop())
      sampleStream = null
      sampleRecorder = null
      sampleRecording = false
      message = 'Микрофон недоступен для записи образца. Разрешите доступ и повторите попытку.'
    }
  }

  const deleteVoice = async (id: string) => {
    const result = await window.electronAPI.deleteF5Voice?.(id)
    if (result?.error) message = result.error
    if (voiceId === id) await chooseVoice(null)
    await refreshVoices()
  }

  const playAudio = async (blob: Blob) => {
    stopOutput()
    activeAudioUrl = URL.createObjectURL(blob)
    const audio = new Audio(activeAudioUrl)
    activeAudio = audio
    outputContext = new AudioContext()
    outputAnalyser = outputContext.createAnalyser()
    outputAnalyser.fftSize = 1024
    const source = outputContext.createMediaElementSource(audio)
    source.connect(outputAnalyser)
    outputAnalyser.connect(outputContext.destination)

    await outputContext.resume()
    await new Promise<void>((resolve, reject) => {
      audio.onended = () => resolve()
      audio.onerror = () => reject(new Error('Не удалось воспроизвести голосовой ответ.'))
      void audio.play().catch(() => reject(new Error('Не удалось включить голосовой ответ.')))
      monitorOutput()
    })
  }

  const speak = async (text: string, isCurrent: () => boolean) => {
    setPhase('speaking', 'Отвечаю голосом…')
    try {
      if (voiceId) {
        const result = await window.electronAPI.f5Speak?.(text, voiceId)
        if (result?.audioBase64) {
          if (!isCurrent()) return
          const bytes = Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0))
          await playAudio(new Blob([bytes], { type: result.mimeType ?? 'audio/wav' }))
          return
        }
      }

      const result = await window.electronAPI.speakText?.(text)
      if (!result?.audioBase64) throw new Error('Не удалось подготовить голосовой ответ.')
      if (!isCurrent()) return
      const bytes = Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0))
      await playAudio(new Blob([bytes], { type: 'audio/wav' }))
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'Не удалось воспроизвести голосовой ответ.')
    } finally {
      stopOutput()
    }
  }

  const finishRecording = async () => {
    if (finishing || !recorder) return
    finishing = true
    const activeTurn = ++turnId
    const controller = new AbortController()
    turnController = controller
    const isCurrent = () => !destroyed && activeTurn === turnId && !controller.signal.aborted
    stopLevelMonitor()
    clearNoSpeechTimeout()
    if (speechStartedAt) {
      speechDurationMs += performance.now() - speechStartedAt
      speechStartedAt = 0
    }
    const audio = await recorderBlob()
    recorder = null
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    inputContext?.close().catch(() => {})
    inputContext = null
    inputAnalyser = null

    if (speechDurationMs < MIN_SPEECH_DURATION_MS) {
      if (isCurrent()) finishing = false
      if (turnController === controller) turnController = null
      speechDurationMs = 0
      setPhase('ready', 'Я не услышал речь. Нажмите круг и попробуйте ещё раз.')
      return
    }

    try {
      if (!isCurrent()) return
      setPhase('thinking', 'Обрабатываю запрос…')
      const transcript = await window.electronAPI.transcribeLocalVoice?.(
        await audio.arrayBuffer(),
        undefined,
        audio.type.split(';', 1)[0] || 'audio/webm'
      )
      if (!isCurrent()) return
      const text = transcript?.text?.trim()
      if (!text) throw new Error('Пустой ответ распознавания.')
      const messages = [...conversation, { role: 'user' as const, content: text }]
      const answer = await window.electronAPI.replyLocalVoice(messages)
      if (!isCurrent()) return
      conversation = [...messages, { role: 'assistant' as const, content: answer.text }].slice(-8)
      await speak(answer.text, isCurrent)
      if (!isCurrent()) return
      setPhase('ready', 'Нажмите на круг, чтобы продолжить разговор.')
    } catch (error) {
      if (isCurrent()) setPhase('error', error instanceof Error ? error.message : 'Не удалось обработать голосовой запрос.')
    } finally {
      if (activeTurn === turnId) finishing = false
      if (turnController === controller) turnController = null
    }
  }

  const startRecording = async () => {
    stopOutput()
    if (phase === 'listening') {
      await finishRecording()
      return
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      inputContext = new AudioContext()
      inputAnalyser = inputContext.createAnalyser()
      inputAnalyser.fftSize = 1024
      inputContext.createMediaStreamSource(stream).connect(inputAnalyser)
      chunks = []
      recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
      })
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.start(250)
      heardSpeechAt = 0
      speechStartedAt = 0
      speechDurationMs = 0
      silenceStartedAt = 0
      setPhase('listening', 'Слушаю… Нажмите круг ещё раз, чтобы закончить.')
      noSpeechTimeout = window.setTimeout(() => {
        if (!heardSpeechAt) void finishRecording()
      }, NO_SPEECH_TIMEOUT_MS)
      monitorInput()
    } catch {
      stopInput()
      setPhase('error', 'Микрофон недоступен. Разрешите доступ и попробуйте ещё раз.')
    }
  }

  onMount(() => {
    void refreshVoices()
  })

  onDestroy(() => {
    destroyed = true
    turnId += 1
    turnController?.abort()
    void stopSampleRecording(true)
    clearSamplePreview()
    stopInput()
    stopOutput()
  })
</script>

<section class="relative h-full overflow-y-auto bg-[#01031d] px-6 py-8 text-white" data-roma-workspace="voice" data-voice-phase={phase}>
  <div class="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center py-10 text-center">
    <p class="text-sm uppercase tracking-[0.28em] text-[#7fc3ff]">RomaAI</p>
    <h1 class="mt-3 text-4xl font-semibold">Voice</h1>
    <p class="mt-3 max-w-lg text-white/60">Живой разговор с локальной моделью: распознанный текст и ответ остаются вне экрана.</p>

    <button
      class:voice-orb-active={phase === 'listening' || phase === 'thinking' || phase === 'speaking'}
      class="voice-orb mt-12 grid h-56 w-56 place-items-center rounded-full border border-[#89c2ff]/70 bg-gradient-to-br from-[#2969d6] via-[#4c167e] to-[#18032f] shadow-[0_0_80px_rgba(78,131,255,0.32)] transition"
      style={`--voice-level: ${Math.max(0.02, level)}`}
      onclick={startRecording}
      aria-label={phase === 'listening' ? 'Остановить запись' : 'Начать голосовой разговор'}
      disabled={phase === 'thinking' || phase === 'speaking'}
    >
      <span class="text-5xl" aria-hidden="true">{phase === 'listening' ? '◼' : phase === 'speaking' ? '◌' : '◉'}</span>
    </button>

    <p class="mt-8 rounded-full border border-[#5a97ed]/35 bg-[#091f4d] px-5 py-3 text-sm text-[#e2f0ff]" aria-live="polite">{message}</p>

    <button class="mt-8 rounded-2xl border border-[#639de9]/55 bg-[#09245a] px-5 py-3 text-sm font-medium text-white transition hover:bg-[#133a83]" onclick={() => (settingsOpen = !settingsOpen)}>
      {settingsOpen ? 'Скрыть настройки голоса' : 'Настроить личный голос'}
    </button>

    {#if settingsOpen}
      <section class="mt-5 w-full rounded-[28px] border border-[#5a97ed]/35 bg-[#081a44] p-5 text-left" aria-label="Настройки личного голоса">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-xl font-semibold">Мой голос</h2>
            <p class="mt-1 text-sm text-white/60">Образцы и синтез хранятся и работают только на этом компьютере.</p>
          </div>
          {#if !f5State.ready}
            <button class="rounded-xl bg-[#1767dd] px-4 py-2 text-sm font-semibold disabled:opacity-50" onclick={installF5} disabled={installing}>
              {installing ? 'Подготавливаю…' : 'Подготовить F5-TTS'}
            </button>
          {/if}
        </div>

        {#if f5State.available}
          <div class="mt-5 grid gap-3 sm:grid-cols-2">
            <button class="rounded-2xl border p-4 text-left {voiceId === null ? 'border-[#7fc3ff] bg-[#123974]' : 'border-[#5a97ed]/30 bg-[#071a42]'}" onclick={() => chooseVoice(null)}>
              <strong>Piper</strong>
              <span class="mt-1 block text-sm text-white/60">Стандартный локальный голос</span>
            </button>
            {#each voices as voice}
              <div class="rounded-2xl border border-[#5a97ed]/30 bg-[#071a42] p-4">
                <button class="w-full text-left" onclick={() => chooseVoice(voice.id)}>
                  <strong>{voice.name}</strong>
                  <span class="mt-1 block text-sm text-white/60">{voice.durationSeconds ?? 0} сек. · {voiceId === voice.id ? 'Выбрано' : 'Выбрать'}</span>
                </button>
                <button class="mt-3 text-sm text-[#ffb8cb]" onclick={() => deleteVoice(voice.id)}>Удалить</button>
              </div>
            {/each}
          </div>

          <div class="mt-5 rounded-2xl border border-dashed border-[#639de9]/55 bg-[#25064e]/60 p-4">
            <h3 class="font-semibold">Добавить голос</h3>
            <p class="mt-1 text-sm text-white/60">Выберите чистую запись речи на 5–30 секунд.</p>
            <input bind:this={sampleInput} class="sr-only" type="file" accept="audio/wav,audio/mpeg,audio/flac,audio/ogg" onchange={selectSampleFile} />
            <div class="mt-4 flex flex-wrap items-center gap-3">
              <button class="rounded-xl border border-[#5ba6ff] bg-[#174783] px-4 py-2 text-sm font-semibold disabled:opacity-50" type="button" onclick={() => sampleInput?.click()} disabled={uploading || sampleRecording}>
                Выбрать аудиофайл
              </button>
              <button class="rounded-xl border border-[#8d70ff] bg-[#3b146a] px-4 py-2 text-sm font-semibold disabled:opacity-50" type="button" onclick={() => sampleRecording ? void stopSampleRecording() : void startSampleRecording()} disabled={uploading}>
                {sampleRecording ? 'Остановить запись' : 'Записать образец'}
              </button>
              <span class="text-sm text-white/70">{sampleFile ? `Выбран: ${sampleFile.name}` : 'Файл пока не выбран'}</span>
            </div>
            {#if sampleRecording}
              <p class="mt-3 text-sm text-[#c9b5ff]">● Запись: {sampleElapsedSeconds} сек. из 30 сек.</p>
            {/if}
            {#if samplePreviewUrl}
              <div class="mt-4 rounded-xl border border-[#639de9]/35 bg-[#061738] p-3">
                <p class="text-sm font-medium">Прослушать образец</p>
                <audio bind:this={samplePreviewAudio} class="mt-2 w-full" controls src={samplePreviewUrl}></audio>
              </div>
            {/if}
            <label class="mt-4 flex gap-3 text-sm text-white/80">
              <input bind:checked={consent} type="checkbox" />
              <span>Подтверждаю согласие человека на локальное использование этого образца голоса.</span>
            </label>
            <button class="mt-4 rounded-xl bg-[#1767dd] px-4 py-2 text-sm font-semibold disabled:opacity-50" onclick={uploadSample} disabled={!sampleFile || !consent || uploading}>
              {uploading ? 'Сохраняю…' : 'Сохранить образец'}
            </button>
          </div>
        {:else}
          <p class="mt-5 text-sm text-white/60">{f5State.error ?? 'Пока используется Piper. Личный голос можно подключить после подготовки F5-TTS.'}</p>
        {/if}
      </section>
    {/if}
  </div>
</section>

<style>
  .voice-orb {
    transform: scale(calc(1 + var(--voice-level) * 0.16));
  }

  .voice-orb-active {
    animation: pulse 1.3s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      box-shadow: 0 0 115px rgba(110, 171, 255, 0.72);
    }
  }
</style>
