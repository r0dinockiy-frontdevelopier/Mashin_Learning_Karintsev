<script lang="ts">
  import { onMount } from 'svelte'

  type VideoResponse = {
    device?: string
    mimeType?: string
    videoBase64?: string
  }

  let fileInput = $state<HTMLInputElement>()
  let selectedFile = $state<File | null>(null)
  let sourceUrl = $state('')
  let outputUrl = $state('')
  let text = $state('')
  let message = $state('Проверяю локальный модуль липсинга…')
  let ready = $state(false)
  let installing = $state(false)
  let generating = $state(false)

  const releaseOutput = () => {
    if (outputUrl) URL.revokeObjectURL(outputUrl)
    outputUrl = ''
  }

  const updateStatus = async () => {
    try {
      const status = await window.electronAPI.getVideoStatus?.()
      ready = Boolean(status?.ready)
      message = status?.ready
        ? 'Загрузите портрет и введите текст — ролик создаётся локально на этом компьютере.'
        : status?.installNeeded
          ? 'Для первого ролика нужно подготовить локальный модуль Video.'
          : status?.error ?? 'Модуль Video пока недоступен.'
    } catch {
      message = 'Не удалось проверить локальный модуль Video.'
    }
  }

  const selectFile = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      message = 'Выберите изображение: PNG, JPG, WEBP или другой графический формат.'
      return
    }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl)
    releaseOutput()
    selectedFile = file
    sourceUrl = URL.createObjectURL(file)
    message = `Готово: ${file.name}`
  }

  const install = async () => {
    installing = true
    message = 'Подготавливаю Video. Это может занять несколько минут только при первом запуске.'
    try {
      const status = await window.electronAPI.installVideo?.()
      ready = Boolean(status?.ready)
      message = status?.ready
        ? 'Модуль Video готов. Теперь загрузите портрет и введите текст.'
        : status?.error ?? 'Не удалось подготовить модуль Video.'
    } catch {
      message = 'Не удалось подготовить модуль Video.'
    } finally {
      installing = false
    }
  }

  const generate = async () => {
    const phrase = text.trim()
    if (!selectedFile || !ready || !phrase) return
    generating = true
    releaseOutput()
    message = 'Создаю короткое видео: озвучиваю текст и синхронизирую движение губ…'
    try {
      const payload = await window.electronAPI.generateLipSyncVideo?.(
        await selectedFile.arrayBuffer(),
        selectedFile.name,
        selectedFile.type,
        phrase
      ) as VideoResponse | undefined
      if (!payload?.videoBase64) throw new Error('Локальный модуль Video не вернул готовый ролик.')
      const binary = atob(payload.videoBase64)
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      outputUrl = URL.createObjectURL(new Blob([bytes], { type: payload.mimeType ?? 'video/mp4' }))
      message = `Видео готово${payload.device ? ` · ${payload.device}` : ''}.`
    } catch (error) {
      message = error instanceof Error
        ? error.message.replace(/^Error invoking remote method 'video:generate': (?:Error: )?/, '')
        : 'Не удалось создать видео.'
    } finally {
      generating = false
    }
  }

  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    selectFile(event.dataTransfer?.files.item(0) ?? null)
  }

  onMount(() => {
    void updateStatus()
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl)
      releaseOutput()
    }
  })
</script>

<section class="h-full overflow-y-auto bg-[#01031d] px-6 py-8 text-white" data-roma-video-workspace>
  <div class="mx-auto flex min-h-full max-w-5xl flex-col justify-center">
    <header class="mb-8 text-center">
      <p class="text-sm uppercase tracking-[0.28em] text-[#7fc3ff]">RomaAI</p>
      <h1 class="mt-3 text-4xl font-semibold">Video</h1>
      <p class="mt-3 text-white/60">Один портрет и текст — короткое видео с синхронизацией губ.</p>
    </header>

    <p class="mx-auto mb-5 max-w-2xl rounded-full border border-[#5a97ed]/35 bg-[#0a2154] px-5 py-3 text-center text-sm text-[#d7e9ff]" aria-live="polite">{message}</p>

    {#if !ready}
      <button class="mx-auto mb-6 rounded-2xl bg-[#1767dd] px-5 py-3 font-semibold text-white disabled:opacity-50" onclick={install} disabled={installing}>
        {installing ? 'Подготавливаю…' : 'Подготовить Video'}
      </button>
    {/if}

    <div class="grid gap-6 lg:grid-cols-2">
      <section
        class="min-h-[350px] rounded-[28px] border-2 border-dashed border-[#639de9]/55 bg-[#24064d]/80 p-5"
        ondragover={(event) => event.preventDefault()}
        ondrop={handleDrop}
        role="presentation"
      >
        <input bind:this={fileInput} class="sr-only" type="file" accept="image/*" onchange={(event) => selectFile((event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
        {#if sourceUrl}
          <img class="mx-auto max-h-[410px] w-auto rounded-2xl object-contain" src={sourceUrl} alt="Портрет для создания видео" />
          <button class="mx-auto mt-4 block rounded-xl border border-[#72b0ff]/70 px-4 py-2 text-sm" onclick={() => fileInput?.click()}>Выбрать другое фото</button>
        {:else}
          <div class="flex min-h-[305px] flex-col items-center justify-center text-center">
            <div class="mb-5 text-6xl text-[#79baff]">◌</div>
            <h2 class="text-2xl font-semibold">Загрузите портрет</h2>
            <p class="mt-2 text-white/60">Лучше всего подойдёт одно лицо, смотрящее в камеру.</p>
            <button class="mt-6 rounded-2xl border border-[#72b0ff]/70 px-5 py-3 font-medium transition hover:bg-[#2d1265]" onclick={() => fileInput?.click()}>
              Выбрать изображение
            </button>
          </div>
        {/if}
      </section>

      <section class="flex min-h-[350px] flex-col rounded-[28px] border border-[#5a97ed]/35 bg-[#081a44] p-5">
        <h2 class="text-2xl font-semibold">Текст для видео</h2>
        <p class="mt-2 text-sm text-white/60">До 300 символов. Голос создаётся локально, без отправки фото или текста в облако.</p>
        <textarea bind:value={text} class="mt-5 min-h-40 w-full resize-none rounded-2xl border border-[#5a97ed]/35 bg-[#061439] p-4 text-base outline-none placeholder:text-white/35 focus:border-[#75b4ff]" placeholder="Например: Добро пожаловать в RomaAI!" maxLength={300} aria-label="Текст для видео"></textarea>
        <div class="mt-2 text-right text-xs text-white/45">{text.length}/300</div>
        <button class="mt-auto rounded-2xl bg-[#1767dd] px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" onclick={generate} disabled={!ready || !selectedFile || !text.trim() || generating}>
          {generating ? 'Создаю видео…' : 'Создать видео'}
        </button>
      </section>
    </div>

    <section class="mt-6 min-h-[200px] rounded-[28px] border border-[#5a97ed]/35 bg-[#081a44] p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-2xl font-semibold">Готовое видео</h2>
        {#if outputUrl}
          <a class="rounded-xl border border-[#72b0ff]/70 px-4 py-2 text-sm font-medium" href={outputUrl} download="roma-lipsync.mp4">Сохранить MP4</a>
        {/if}
      </div>
      {#if outputUrl}
        <video class="mt-5 max-h-[460px] w-full rounded-2xl bg-black" controls src={outputUrl} aria-label="Видео с синхронизацией губ">
          <track kind="captions" />
        </video>
      {:else}
        <p class="mt-12 text-center text-white/50">После создания здесь появится короткое видео в формате MP4.</p>
      {/if}
    </section>
  </div>
</section>
