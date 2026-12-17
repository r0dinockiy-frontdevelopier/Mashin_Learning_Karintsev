<script lang="ts">
  type Detection = { label: string; confidence: number; box: number[] }
  type Result = { detections: Detection[]; imageBase64: string; device?: string; warning?: string }
  let input: HTMLInputElement
  let file = $state<File | null>(null)
  let sourceUrl = $state('')
  let result = $state<Result | null>(null)
  let busy = $state(false)
  let message = $state('Загрузите изображение — YOLO обработает его через локальный сервис.')

  const choose = (selected: File | null) => {
    if (!selected) return
    if (!selected.type.startsWith('image/')) { message = 'Нужен файл изображения PNG, JPG или WebP.'; return }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl)
    file = selected
    sourceUrl = URL.createObjectURL(selected)
    result = null
    message = `Файл готов: ${selected.name}`
  }

  async function analyse() {
    if (!file) return
    busy = true
    message = 'YOLO ищет объекты…'
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let binary = ''
      bytes.forEach((value) => (binary += String.fromCharCode(value)))
      const response = await fetch('/api/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, mimeType: file.type, dataBase64: btoa(binary) })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Локальный YOLO-сервис недоступен.')
      result = payload as Result
      message = result.warning ?? `Найдено объектов: ${result.detections.length}.`
    } catch (error) {
      message = error instanceof Error ? error.message : 'Не удалось обработать изображение.'
    } finally { busy = false }
  }
</script>

<section class="workspace foto-workspace">
  <header>
    <span class="eyebrow">ROMAAI · ЛАБОРАТОРНАЯ РАБОТА</span>
    <h1>Foto</h1>
    <p>Выберите фото — результат с выделенными объектами вернётся в этот же интерфейс.</p>
  </header>
  <p class="status" aria-live="polite">{message}</p>
  <div class="foto-grid">
    <section class="dropzone" role="group" aria-label="Загрузка изображения" ondragover={(event) => event.preventDefault()} ondrop={(event) => { event.preventDefault(); choose(event.dataTransfer?.files.item(0) ?? null) }}>
      <input bind:this={input} class="sr-only" type="file" accept="image/*" onchange={(event) => choose((event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
      {#if sourceUrl}
        <img src={sourceUrl} alt="Выбранное изображение" />
        <button onclick={() => input?.click()}>Выбрать другое фото</button>
      {:else}
        <strong>Перетащите фото сюда</strong>
        <span>или выберите файл с компьютера</span>
        <button onclick={() => input?.click()}>Выбрать изображение</button>
      {/if}
    </section>
    <section class="result">
      <div class="result-head"><h2>Результат</h2><button disabled={!file || busy} onclick={analyse}>{busy ? 'Анализирую…' : 'Найти объекты'}</button></div>
      {#if result?.imageBase64}
        <img class="annotated" src={`data:image/png;base64,${result.imageBase64}`} alt="Изображение с рамками объектов" />
        <div class="chips">{#each result.detections as detection}<span>{detection.label} × {Math.round(detection.confidence * 100)}%</span>{/each}</div>
      {:else}<p class="empty">После анализа здесь появится фото с рамками и список объектов.</p>{/if}
    </section>
  </div>
</section>

<style>
  .workspace { min-height: 100dvh; padding: clamp(24px, 5vw, 72px); background: #0d121c; color: #e4e9f2; }
  header { max-width: 760px; margin: 0 auto; text-align: center; } .eyebrow { color: #58a6ff; font-size: 12px; letter-spacing: .24em; } h1 { margin: 14px 0 8px; font-size: clamp(36px, 5vw, 56px); } header p { color: #a7b5cf; }
  .status { width: fit-content; max-width: 100%; margin: 24px auto; padding: 11px 18px; border: 1px solid #3475ce; border-radius: 999px; background: #102b5d; color: #dceaff; text-align: center; }
  .foto-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; max-width: 1180px; margin: 0 auto; } .dropzone, .result { min-height: 360px; padding: 24px; border: 1px solid #2b4d7e; border-radius: 20px; background: #111f3d; } .dropzone { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; border-style: dashed; text-align: center; } .dropzone img, .annotated { max-width: 100%; max-height: 410px; border-radius: 14px; object-fit: contain; } button { padding: 10px 15px; border: 1px solid #4f91e8; border-radius: 10px; background: #1767dd; color: white; cursor: pointer; } button:disabled { opacity: .45; cursor: not-allowed; } .result-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; } h2 { margin: 0; } .empty { display: grid; min-height: 280px; place-items: center; color: #8296b8; text-align: center; } .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; } .chips span { padding: 6px 10px; border-radius: 999px; background: #173770; color: #dceaff; font-size: 13px; } .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); } @media (max-width: 800px) { .foto-grid { grid-template-columns: 1fr; } }
</style>
