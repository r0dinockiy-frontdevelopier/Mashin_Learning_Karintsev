<script lang="ts">
  type Detection = { label: string; confidence: number; box: number[] }
  type VisionResponse = {
    device: string
    detections: Detection[]
    imageBase64: string
    warning?: string | null
  }
  type VisionApi = {
    getStatus: () => Promise<{ ready?: boolean; installNeeded?: boolean; error?: string }>
    install: () => Promise<{ ready?: boolean; error?: string }>
  }
  const getVisionApi = () => (window as Window & { visionAPI?: VisionApi }).visionAPI

  let fileInput: HTMLInputElement
  let selectedFile = $state<File | null>(null)
  let sourceUrl = $state('')
  let result = $state<VisionResponse | null>(null)
  let cameraVideo = $state<HTMLVideoElement | null>(null)
  let cameraStream = $state<MediaStream | null>(null)
  let loading = $state(true)
  let installing = $state(false)
  let detecting = $state(false)
  let message = $state('Проверяю локальный сервис…')

  const apiUrl = 'http://127.0.0.1:8092'

  const checkStatus = async () => {
    loading = true
    try {
      const status = await getVisionApi()?.getStatus()
      message = status?.ready
        ? 'Готово. Обработка выполняется только на этом компьютере.'
        : status?.installNeeded
          ? 'Первый запуск: нужно установить локальный модуль зрения.'
          : status?.error ?? 'Сервис зрения пока недоступен.'
    } catch {
      message = 'Не удалось проверить локальный сервис зрения.'
    } finally {
      loading = false
    }
  }

  const selectFile = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      message = 'Выберите изображение в формате PNG, JPG, WEBP или другом графическом формате.'
      return
    }
    selectedFile = file
    result = null
    if (sourceUrl) URL.revokeObjectURL(sourceUrl)
    sourceUrl = URL.createObjectURL(file)
    message = `Готово к анализу: ${file.name}`
  }

  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    selectFile(event.dataTransfer?.files.item(0) ?? null)
  }

  const openCamera = async () => {
    try {
      cameraStream?.getTracks().forEach((track) => track.stop())
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      if (cameraVideo) cameraVideo.srcObject = cameraStream
      message = 'Камера включена. Сделайте снимок, когда будете готовы.'
    } catch {
      message = 'Не удалось открыть камеру. Проверьте разрешение для RomaWebUI.'
    }
  }

  const captureCamera = async () => {
    if (!cameraVideo?.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = cameraVideo.videoWidth
    canvas.height = cameraVideo.videoHeight
    canvas.getContext('2d')?.drawImage(cameraVideo, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (blob) selectFile(new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' }))
    cameraStream?.getTracks().forEach((track) => track.stop())
    cameraStream = null
  }

  const install = async () => {
    installing = true
    message = 'Устанавливаю локальный YOLO. Это может занять несколько минут и скачает модель только один раз.'
    try {
      const state = await getVisionApi()?.install()
      message = state?.ready
        ? 'Модуль зрения готов. Теперь можно выбрать изображение.'
        : state?.error ?? 'Не удалось установить модуль зрения.'
    } catch {
      message = 'Не удалось установить модуль зрения.'
    } finally {
      installing = false
    }
  }

  const detect = async () => {
    if (!selectedFile) return
    detecting = true
    result = null
    message = 'YOLO ищет объекты на изображении…'
    try {
      const form = new FormData()
      form.append('image', selectedFile)
      const response = await fetch(`${apiUrl}/detect`, { method: 'POST', body: form })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.detail ?? 'Не удалось обработать изображение.')
      result = payload as VisionResponse
      message = result.warning ?? `Найдено объектов: ${result.detections.length}. Устройство: ${result.device}.`
    } catch (error) {
      message = error instanceof Error ? error.message : 'Не удалось обработать изображение.'
    } finally {
      detecting = false
    }
  }

  void checkStatus()
</script>

<main class="min-h-screen bg-[#071c38] px-5 py-6 text-white sm:px-10">
  <section class="mx-auto max-w-6xl">
    <header class="mb-7 flex flex-wrap items-center justify-between gap-4">
      <div>
        <p class="text-sm font-semibold tracking-[0.18em] text-sky-300">ROMAWEBUI</p>
        <h1 class="mt-1 text-3xl font-semibold">Зрение</h1>
        <p class="mt-2 max-w-2xl text-sm text-slate-300">Локальное распознавание объектов с помощью YOLO. Файлы не отправляются в интернет.</p>
      </div>
      {#if loading}
        <span class="rounded-full border border-sky-400/50 px-4 py-2 text-sm text-sky-100">Проверка…</span>
      {:else if message.includes('нужно установить')}
        <button class="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#071c38] disabled:opacity-60" onclick={install} disabled={installing}>
          {installing ? 'Устанавливаю…' : 'Установить YOLO'}
        </button>
      {/if}
    </header>

    <p class="mb-5 rounded-xl border border-sky-300/30 bg-[#0c2c58] px-4 py-3 text-sm text-sky-100" aria-live="polite">{message}</p>

    <div class="grid gap-6 lg:grid-cols-2">
      <section
        class="min-h-80 rounded-2xl border-2 border-dashed border-sky-300/45 bg-[#0c2c58] p-5 transition hover:border-sky-300"
        ondragover={(event) => event.preventDefault()}
        ondrop={handleDrop}
        role="presentation"
      >
        <input bind:this={fileInput} class="sr-only" type="file" accept="image/*" onchange={(event) => selectFile((event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
        {#if sourceUrl}
          <img class="mx-auto max-h-[430px] w-auto rounded-xl object-contain" src={sourceUrl} alt="Выбранное изображение" />
        {:else if cameraStream}
          <div class="flex h-72 flex-col items-center justify-center gap-4">
            <video bind:this={cameraVideo} class="max-h-60 rounded-xl" autoplay playsinline muted></video>
            <button class="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#071c38]" onclick={captureCamera}>Сделать снимок</button>
          </div>
        {:else}
          <div class="flex h-72 flex-col items-center justify-center text-center">
            <div class="mb-4 text-5xl">◌</div>
            <h2 class="text-xl font-semibold">Перетащите изображение</h2>
            <p class="mt-2 text-sm text-slate-300">или выберите файл с компьютера</p>
            <div class="mt-5 flex gap-3">
              <button class="rounded-xl border border-sky-300/60 px-4 py-2 text-sm font-medium hover:bg-sky-300/10" onclick={() => fileInput?.click()}>Выбрать изображение</button>
              <button class="rounded-xl border border-sky-300/60 px-4 py-2 text-sm font-medium hover:bg-sky-300/10" onclick={openCamera}>Камера</button>
            </div>
          </div>
        {/if}
      </section>

      <section class="rounded-2xl border border-sky-300/30 bg-[#0c2c58] p-5">
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-xl font-semibold">Результат</h2>
          <button class="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#071c38] disabled:cursor-not-allowed disabled:opacity-50" onclick={detect} disabled={!selectedFile || detecting || installing}>
            {detecting ? 'Анализирую…' : 'Найти объекты'}
          </button>
        </div>
        {#if result}
          <p class="mt-4 inline-flex rounded-full border border-sky-300/40 px-3 py-1 text-xs text-sky-100">Устройство: {result.device.toUpperCase()}</p>
          <img class="mt-5 max-h-80 w-full rounded-xl object-contain" src={`data:image/png;base64,${result.imageBase64}`} alt="Изображение с найденными объектами" />
          <div class="mt-5 space-y-2">
            {#each result.detections as detection}
              <div class="flex items-center justify-between rounded-lg bg-[#071c38] px-3 py-2 text-sm">
                <span>{detection.label}</span>
                <span class="text-sky-200">{Math.round(detection.confidence * 100)}%</span>
              </div>
            {:else}
              <p class="rounded-lg bg-[#071c38] p-3 text-sm text-slate-300">YOLO не нашёл знакомых объектов на этом изображении.</p>
            {/each}
          </div>
        {:else}
          <div class="flex h-72 items-center justify-center text-center text-sm text-slate-300">После анализа здесь появятся изображение с рамками и список найденных объектов.</div>
        {/if}
      </section>
    </div>
  </section>
</main>
