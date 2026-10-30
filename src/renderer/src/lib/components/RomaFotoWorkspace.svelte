<script lang="ts">
  import { onMount } from 'svelte'

  type Detection = { label: string; confidence: number }
  type VisionResponse = {
    device?: string
    detections?: Detection[]
    imageBase64?: string
    warning?: string | null
  }

  let fileInput = $state<HTMLInputElement>()
  let selectedFile = $state<File | null>(null)
  let sourceUrl = $state('')
  let result = $state<VisionResponse | null>(null)
  let message = $state('Проверяю локальный модуль распознавания…')
  let ready = $state(false)
  let installing = $state(false)
  let detecting = $state(false)

  const apiUrl = 'http://127.0.0.1:8092'
  const groupedDetections = $derived.by(() => {
    const groups = new Map<string, { count: number; confidence: number }>()
    for (const detection of result?.detections ?? []) {
      const group = groups.get(detection.label) ?? { count: 0, confidence: 0 }
      group.count += 1
      group.confidence = Math.max(group.confidence, detection.confidence)
      groups.set(detection.label, group)
    }
    return [...groups.entries()].map(([label, group]) => ({ label, ...group }))
  })

  const updateStatus = async () => {
    try {
      const status = await window.electronAPI.getVisionStatus?.()
      ready = Boolean(status?.ready)
      message = status?.ready
        ? 'Выберите фото — обработка выполняется только на этом компьютере.'
        : status?.installNeeded
          ? 'Для первого запуска нужно подготовить локальный модуль зрения.'
          : status?.error ?? 'Модуль зрения пока недоступен.'
    } catch {
      message = 'Не удалось проверить локальный модуль зрения.'
    }
  }

  const selectFile = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      message = 'Выберите изображение: PNG, JPG, WEBP или другой графический формат.'
      return
    }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl)
    selectedFile = file
    sourceUrl = URL.createObjectURL(file)
    result = null
    message = `Готово: ${file.name}`
  }

  const install = async () => {
    installing = true
    message = 'Подготавливаю локальный YOLO. Это может занять несколько минут только при первом запуске.'
    try {
      const status = await window.electronAPI.installVision?.()
      ready = Boolean(status?.ready)
      message = status?.ready
        ? 'Модуль зрения готов. Теперь выберите фото.'
        : status?.error ?? 'Не удалось подготовить модуль зрения.'
    } catch {
      message = 'Не удалось подготовить модуль зрения.'
    } finally {
      installing = false
    }
  }

  const analyse = async () => {
    if (!selectedFile || !ready) return
    detecting = true
    result = null
    message = 'Ищу объекты на изображении…'
    try {
      const form = new FormData()
      form.append('image', selectedFile)
      const response = await fetch(`${apiUrl}/detect`, { method: 'POST', body: form })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.detail ?? 'Не удалось обработать изображение.')
      result = payload as VisionResponse
      message = result.warning ?? `Найдено объектов: ${result.detections?.length ?? 0}.`
    } catch (error) {
      message = error instanceof Error ? error.message : 'Не удалось обработать изображение.'
    } finally {
      detecting = false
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
    }
  })
</script>

<section class="h-full overflow-y-auto bg-[#01031d] px-6 py-8 text-white" data-roma-foto-workspace>
  <div class="mx-auto flex min-h-full max-w-5xl flex-col justify-center">
    <header class="mb-8 text-center">
      <p class="text-sm uppercase tracking-[0.28em] text-[#7fc3ff]">RomaAI</p>
      <h1 class="mt-3 text-4xl font-semibold">Foto</h1>
      <p class="mt-3 text-white/60">Загрузите фото — YOLO выделит найденные объекты прямо здесь.</p>
    </header>

    <p class="mx-auto mb-5 max-w-2xl rounded-full border border-[#5a97ed]/35 bg-[#0a2154] px-5 py-3 text-center text-sm text-[#d7e9ff]" aria-live="polite">{message}</p>

    {#if !ready}
      <button class="mx-auto mb-6 rounded-2xl bg-[#1767dd] px-5 py-3 font-semibold text-white disabled:opacity-50" onclick={install} disabled={installing}>
        {installing ? 'Подготавливаю…' : 'Подготовить YOLO'}
      </button>
    {/if}

    <div class="grid gap-6 lg:grid-cols-2">
      <section
        class="min-h-[330px] rounded-[28px] border-2 border-dashed border-[#639de9]/55 bg-[#24064d]/80 p-5"
        ondragover={(event) => event.preventDefault()}
        ondrop={handleDrop}
        role="presentation"
      >
        <input bind:this={fileInput} class="sr-only" type="file" accept="image/*" onchange={(event) => selectFile((event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
        {#if sourceUrl}
          <img class="mx-auto max-h-[420px] w-auto rounded-2xl object-contain" src={sourceUrl} alt="Выбранное изображение" />
        {:else}
          <div class="flex min-h-[285px] flex-col items-center justify-center text-center">
            <div class="mb-5 text-6xl text-[#79baff]">◌</div>
            <h2 class="text-2xl font-semibold">Перетащите изображение</h2>
            <p class="mt-2 text-white/60">или выберите файл с компьютера</p>
            <button class="mt-6 rounded-2xl border border-[#72b0ff]/70 px-5 py-3 font-medium transition hover:bg-[#2d1265]" onclick={() => fileInput?.click()}>
              Выбрать изображение
            </button>
          </div>
        {/if}
      </section>

      <section class="min-h-[330px] rounded-[28px] border border-[#5a97ed]/35 bg-[#081a44] p-5">
        <div class="flex items-center justify-between gap-4">
          <h2 class="text-2xl font-semibold">Результат</h2>
          <button class="rounded-2xl bg-[#1767dd] px-4 py-2.5 font-semibold disabled:cursor-not-allowed disabled:opacity-50" onclick={analyse} disabled={!selectedFile || !ready || detecting}>
            {detecting ? 'Анализирую…' : 'Найти объекты'}
          </button>
        </div>

        {#if result?.imageBase64}
          <img class="mt-5 max-h-[360px] w-full rounded-2xl object-contain" src={`data:image/png;base64,${result.imageBase64}`} alt="Изображение с выделенными объектами" />
          <div class="mt-5 flex flex-wrap gap-2">
            {#each groupedDetections as detection}
              <span class="rounded-full border border-[#75b4ff]/45 bg-[#173770] px-3 py-1.5 text-sm">{detection.label} × {detection.count} · до {Math.round(detection.confidence * 100)}%</span>
            {:else}
              <p class="rounded-2xl bg-[#0d2559] px-4 py-3 text-sm text-[#d7e9ff]">YOLO не обнаружил объектов на этом изображении.</p>
            {/each}
          </div>
        {:else}
          <div class="flex min-h-[230px] items-center justify-center text-center text-white/50">После анализа здесь появится изображение с рамками и список объектов.</div>
        {/if}
      </section>
    </div>
  </div>
</section>
