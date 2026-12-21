<script lang="ts">
  import { onDestroy } from 'svelte'

  let audioUrl = $state('')
  let disposed = false
  onDestroy(() => {
    disposed = true
    if (recorder) recorder.onstop = null
    stream?.getTracks().forEach(track => track.stop())
    for (const url of [imageUrl, outputUrl, audioUrl]) if (url) URL.revokeObjectURL(url)
  })

  let imageInput: HTMLInputElement
  let image = $state<File | null>(null)
  let imageUrl = $state('')
  let audio = $state<Blob | null>(null)
  let text = $state('')
  let outputUrl = $state('')
  let recording = $state(false)
  let busy = $state(false)
  let message = $state('Загрузите портрет. Запишите голос или введите текст для автоматической озвучки.')
  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let chunks: Blob[] = []

  function choose(file: File | null) {
    if (!file || !file.type.startsWith('image/')) { if (file) message = 'Нужен портрет в формате PNG, JPG или WebP.'; return }
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    image = file
    imageUrl = URL.createObjectURL(file)
    message = `Портрет готов: ${file.name}`
  }

  async function record() {
    if (recording) { recorder?.stop(); return }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (disposed) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      chunks = []
      recorder = new MediaRecorder(stream)
      recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
      recorder.onstop = () => {
        audio = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' })
        if (audioUrl) URL.revokeObjectURL(audioUrl)
        audioUrl = URL.createObjectURL(audio)
        stream?.getTracks().forEach((track) => track.stop())
        stream = null
        recording = false
        message = 'Аудио записано. Можно создать видео.'
      }
      recorder.start()
      recording = true
      message = 'Запись идёт… нажмите кнопку ещё раз, чтобы остановить.'
    } catch { stream?.getTracks().forEach(track => track.stop()); message = 'Не удалось получить доступ к микрофону.' }
  }

  async function generate() {
    if (!image || (!audio && !text.trim())) return
    busy = true
    message = 'Создаю ролик и синхронизирую губы…'
    try {
      const imageBytes = new Uint8Array(await image.arrayBuffer())
      let imageBinary = ''; imageBytes.forEach((value) => (imageBinary += String.fromCharCode(value)))
      let audioBase64 = ''
      if (audio) {
        const audioBytes = new Uint8Array(await audio.arrayBuffer())
        let audioBinary = ''; audioBytes.forEach((value) => (audioBinary += String.fromCharCode(value)))
        audioBase64 = btoa(audioBinary)
      }
      const response = await fetch('/api/video', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: image.name, mimeType: image.type, imageBase64: btoa(imageBinary), audioBase64, audioType: audio?.type, text: audio ? '': text })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Локальный Video-сервис недоступен.')
      const binary = atob(payload.videoBase64)
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      if (outputUrl) URL.revokeObjectURL(outputUrl)
      outputUrl = URL.createObjectURL(new Blob([bytes], { type: payload.mimeType ?? 'video/mp4' }))
      message = 'Видео готово — можно воспроизвести его здесь.'
    } catch (error) { message = error instanceof Error ? error.message : 'Не удалось создать видео.' }
    finally { busy = false }
  }
</script>

<section class="workspace video-workspace">
  <header><span class="eyebrow">ROMAAI · ЛАБОРАТОРНАЯ РАБОТА</span><h1>Video</h1><p>Фото + текст или голосовая запись — короткий ролик с липсингом губ прямо в этой вкладке.</p></header>
  <p class="status" aria-live="polite">{message}</p>
  <div class="video-grid">
    <section class="card">
      <input bind:this={imageInput} class="sr-only" type="file" accept="image/*" onchange={(event) => choose((event.currentTarget as HTMLInputElement).files?.item(0) ?? null)} />
      {#if imageUrl}<img src={imageUrl} alt="Портрет для липсинга" /><button onclick={() => imageInput?.click()}>Выбрать другой портрет</button>{:else}<strong>Выберите портрет</strong><button onclick={() => imageInput?.click()}>Загрузить фото</button>{/if}
    </section>
    <section class="card controls">
      <label for="video-text">Текст для озвучки (обязательно, если без записи)</label><textarea id="video-text" bind:value={text} maxlength="300" placeholder="Например: Добрый день!"></textarea>
      <button disabled={busy} class:recording onclick={record}>{recording ? 'Остановить запись' : 'Записать голос'}</button>
      <button disabled={!image || (!audio && !text.trim()) || busy || recording} onclick={generate}>{busy ? 'Генерирую…' : 'Создать Video'}</button>
      {#if audio}<audio controls src={audioUrl}></audio><button disabled={busy || recording} onclick={() => { audio = null; URL.revokeObjectURL(audioUrl); audioUrl = '' }}>Удалить запись</button>{/if}
    </section>
  </div>
  {#if outputUrl}<section class="output"><h2>Готовый ролик</h2><video controls src={outputUrl}><track kind="captions" /></video></section>{/if}
</section>

<style>
  .workspace { min-height: 100dvh; padding: clamp(24px, 5vw, 72px); background: #0d121c; color: #e4e9f2; } header { max-width: 760px; margin: 0 auto; text-align: center; } .eyebrow { color: #58a6ff; font-size: 12px; letter-spacing: .24em; } h1 { margin: 14px 0 8px; font-size: clamp(36px, 5vw, 56px); } header p { color: #a7b5cf; } .status { width: fit-content; max-width: 100%; margin: 24px auto; padding: 11px 18px; border: 1px solid #3475ce; border-radius: 999px; background: #102b5d; color: #dceaff; text-align: center; } .video-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; max-width: 980px; margin: 0 auto; } .card, .output { padding: 24px; border: 1px solid #2b4d7e; border-radius: 20px; background: #111f3d; } .card { min-height: 320px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 14px; text-align: center; } .card img, video { max-width: 100%; max-height: 340px; border-radius: 14px; object-fit: contain; } .controls { align-items: stretch; text-align: left; } textarea { min-height: 90px; padding: 12px; border: 1px solid #385986; border-radius: 10px; background: #0b1730; color: white; resize: vertical; } button { padding: 10px 15px; border: 1px solid #4f91e8; border-radius: 10px; background: #1767dd; color: white; cursor: pointer; } button:disabled { opacity: .45; cursor: not-allowed; } button.recording { background: #9c3154; } .output { max-width: 980px; margin: 20px auto 0; } .output h2 { margin-top: 0; } .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); } @media (max-width: 800px) { .video-grid { grid-template-columns: 1fr; } }
</style>
