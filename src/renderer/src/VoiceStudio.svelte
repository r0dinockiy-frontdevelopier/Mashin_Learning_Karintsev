<script lang="ts">
  type Voice = { id: string; name: string; durationSeconds: number }
  type State = { ready?: boolean; available?: boolean; installed?: boolean; device?: string; error?: string }
  type VoiceStudioApi = {
    getStatus: () => Promise<State>
    install: () => Promise<State>
    listVoices: () => Promise<{ voices?: Voice[]; error?: string }>
    uploadVoice: (audio: ArrayBuffer, name: string, transcript: string) => Promise<{ voice?: Voice; error?: string }>
    deleteVoice: (voiceId: string) => Promise<{ deleted?: boolean; error?: string }>
    getSettings: () => Promise<{ voiceId?: string | null }>
    setVoice: (voiceId: string | null) => Promise<{ voiceId?: string | null }>
    speak: (text: string, voiceId?: string | null) => Promise<{ audioBase64?: string; mimeType?: string; error?: string }>
  }
  const getVoiceStudioApi = () => (window as Window & { voiceStudioAPI?: VoiceStudioApi }).voiceStudioAPI

  let voices = $state<Voice[]>([])
  let activeVoiceId = $state<string | null>(null)
  let status = $state<State>({})
  let consent = $state(false)
  let transcript = $state('')
  let selectedFile = $state<File | null>(null)
  let installing = $state(false)
  let uploading = $state(false)
  let message = $state('Проверяю локальный голосовой модуль…')
  let audio: HTMLAudioElement | null = null

  const refresh = async () => {
    status = await getVoiceStudioApi()?.getStatus() ?? { ready: false, error: 'Нет доступа к локальному модулю.' }
    const settings = await getVoiceStudioApi()?.getSettings()
    activeVoiceId = settings?.voiceId ?? null
    if (status.available) {
      const response = await getVoiceStudioApi()?.listVoices()
      voices = response?.voices ?? []
      message = response?.error ?? (status.ready
        ? `F5-TTS готов${status.device ? ` (${status.device.toUpperCase()})` : ''}.`
        : 'Образцы доступны. Для проверки синтеза подготовьте модель F5-TTS.')
    } else {
      message = status.installed === false
        ? 'F5-TTS не установлен. Обычная озвучка Piper уже работает и остаётся выбором по умолчанию.'
        : status.error ?? 'Локальный голосовой модуль недоступен.'
    }
  }

  const install = async () => {
    installing = true
    message = 'Устанавливаю F5-TTS локально. Первый запуск может занять несколько минут.'
    try {
      const prepared = await getVoiceStudioApi()?.install()
      await refresh()
      if (prepared?.error) message = prepared.error
    } finally {
      installing = false
    }
  }

  const choosePiper = async () => {
    activeVoiceId = null
    await getVoiceStudioApi()?.setVoice(null)
    message = 'Выбран Piper — стандартная локальная озвучка RomaWebUI.'
  }

  const chooseVoice = async (voiceId: string) => {
    activeVoiceId = voiceId
    await getVoiceStudioApi()?.setVoice(voiceId)
    message = 'Выбран «Мой голос». Следующие озвученные ответы будут сформированы локально через F5-TTS.'
  }

  const upload = async () => {
    if (!selectedFile || !consent) {
      message = 'Выберите образец и подтвердите согласие перед сохранением.'
      return
    }
    uploading = true
    try {
      const result = await getVoiceStudioApi()?.uploadVoice(await selectedFile.arrayBuffer(), selectedFile.name, transcript)
      if (result?.error) {
        message = result.error
      } else {
        selectedFile = null
        transcript = ''
        consent = false
        await refresh()
        if (result?.voice) await chooseVoice(result.voice.id)
      }
    } finally {
      uploading = false
    }
  }

  const deleteVoice = async (voiceId: string) => {
    const result = await getVoiceStudioApi()?.deleteVoice(voiceId)
    if (result?.error) message = result.error
    await refresh()
  }

  const preview = async (voiceId: string) => {
    const result = await getVoiceStudioApi()?.speak('Привет! Это проверка локального голоса RomaWebUI.', voiceId)
    if (!result?.audioBase64) {
      message = result?.error ?? 'Не удалось подготовить голосовой пример.'
      return
    }
    const bytes = Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType ?? 'audio/wav' }))
    audio?.pause()
    audio = new Audio(url)
    audio.onended = () => URL.revokeObjectURL(url)
    await audio.play()
  }

  void refresh()
</script>

<main class="min-h-screen bg-[#071c38] px-5 py-6 text-white sm:px-10">
  <section class="mx-auto max-w-4xl">
    <header class="mb-7 flex flex-wrap items-center justify-between gap-4">
      <div>
        <p class="text-sm font-semibold tracking-[0.18em] text-sky-300">ROMAWEBUI</p>
        <h1 class="mt-1 text-3xl font-semibold">Голос</h1>
        <p class="mt-2 text-sm text-slate-300">Выберите обычную озвучку Piper или подготовьте личный образец голоса для F5-TTS.</p>
      </div>
      {#if !status.ready}
        <button class="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#071c38] disabled:opacity-60" onclick={install} disabled={installing}>
          {installing ? 'Устанавливаю…' : 'Установить F5-TTS'}
        </button>
      {/if}
    </header>

    <p class="mb-5 rounded-xl border border-sky-300/30 bg-[#0c2c58] px-4 py-3 text-sm text-sky-100" aria-live="polite">{message}</p>

    <section class="rounded-2xl border border-sky-300/30 bg-[#0c2c58] p-5">
      <h2 class="text-xl font-semibold">Движок озвучки</h2>
      <button class="mt-4 flex w-full items-center justify-between rounded-xl border p-4 text-left {activeVoiceId === null ? 'border-sky-300 bg-sky-300/10' : 'border-sky-300/25'}" onclick={choosePiper}>
        <span><strong>Piper</strong><br /><small class="text-slate-300">Стандартная локальная озвучка. Не требует настройки голоса.</small></span>
        {#if activeVoiceId === null}<span class="text-sky-200">Выбрано</span>{/if}
      </button>
      <div class="mt-3 rounded-xl border border-sky-300/25 p-4">
        <strong>Мой голос</strong>
        <p class="mt-1 text-sm text-slate-300">F5-TTS использует только сохранённый на этом компьютере образец. На RTX 3050 с 4 ГБ памяти возможен более медленный режим CPU.</p>
      </div>
    </section>

    {#if status.available}
      <section class="mt-6 rounded-2xl border border-sky-300/30 bg-[#0c2c58] p-5">
        <h2 class="text-xl font-semibold">Добавить образец</h2>
        <p class="mt-2 text-sm text-slate-300">Поддерживаются WAV, MP3, FLAC и OGG. Оптимально: чистая речь длительностью 5–30 секунд.</p>
        <input class="mt-4 block w-full text-sm" type="file" accept="audio/wav,audio/mpeg,audio/flac,audio/ogg" onchange={(event) => (selectedFile = (event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
        <label class="mt-4 block text-sm">Текст образца (необязательно, но повышает качество)
          <textarea bind:value={transcript} class="mt-2 min-h-20 w-full rounded-xl border border-sky-300/30 bg-[#071c38] p-3 text-white" placeholder="Что произнесено в аудиозаписи?"></textarea>
        </label>
        <label class="mt-4 flex gap-3 rounded-xl border border-amber-300/40 bg-amber-200/10 p-3 text-sm text-amber-50">
          <input bind:checked={consent} type="checkbox" />
          <span>Подтверждаю согласие человека, чей голос я сохраняю, на локальное использование этого образца для озвучки.</span>
        </label>
        <button class="mt-4 rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#071c38] disabled:opacity-50" onclick={upload} disabled={!selectedFile || !consent || uploading}>
          {uploading ? 'Сохраняю…' : 'Сохранить образец'}
        </button>
      </section>

      <section class="mt-6 rounded-2xl border border-sky-300/30 bg-[#0c2c58] p-5">
        <h2 class="text-xl font-semibold">Сохранённые образцы</h2>
        <div class="mt-4 space-y-3">
          {#each voices as voice}
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#071c38] p-4">
              <div><strong>{voice.name}</strong><p class="text-sm text-slate-300">{voice.durationSeconds} сек.</p></div>
              <div class="flex gap-2">
                <button class="rounded-lg border border-sky-300/40 px-3 py-2 text-sm" onclick={() => preview(voice.id)}>Проверить</button>
                <button class="rounded-lg border border-sky-300/40 px-3 py-2 text-sm" onclick={() => chooseVoice(voice.id)}>{activeVoiceId === voice.id ? 'Выбрано' : 'Выбрать'}</button>
                <button class="rounded-lg border border-red-300/50 px-3 py-2 text-sm text-red-100" onclick={() => deleteVoice(voice.id)}>Удалить</button>
              </div>
            </div>
          {:else}
            <p class="rounded-xl bg-[#071c38] p-4 text-sm text-slate-300">Образцы ещё не сохранены. Обычная озвучка Piper остаётся активной.</p>
          {/each}
        </div>
      </section>
    {/if}
  </section>
</main>
