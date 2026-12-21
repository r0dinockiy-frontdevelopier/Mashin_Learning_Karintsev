<script lang="ts">
  import Products from './components/RomaProductsWorkspace.svelte'
  import Voice from './components/WebVoiceWorkspace.svelte'
  import Foto from './components/WebFotoWorkspace.svelte'
  import Video from './components/WebVideoWorkspace.svelte'
  import logo from './assets/romaai-logo.png'

  type Workspace = 'chat' | 'voice' | 'foto' | 'video' | 'products' | 'settings'

  const navItems: Array<{ id: Workspace; label: string; description: string }> = [
    { id: 'chat', label: 'Chat', description: 'Диалог с локальной моделью Qwen через Open WebUI.' },
    { id: 'voice', label: 'Voice', description: 'Голосовой режим лабораторной работы.' },
    { id: 'foto', label: 'Foto', description: 'Распознавание объектов на изображении с YOLO.' },
    { id: 'video', label: 'Video', description: 'Липсинг и генерация короткого видео.' },
    { id: 'products', label: 'Зоотовары', description: 'Сопоставление каталогов маркетплейсов.' }
  ]

  let activeWorkspace = $state<Workspace>('products')
  let chatError = $state('')
  let chatPrompt = $state('')
  let chatBusy = $state(false)
  let chatMessages = $state<Array<{ role: 'user' | 'assistant'; content: string; sources?: string[] }>>([])

  const activeItem = () => navItems.find((item) => item.id === activeWorkspace) ?? navItems[4]

  async function sendChat() {
    const prompt = chatPrompt.trim()
    if (!prompt || chatBusy) return
    chatMessages = [...chatMessages, { role: 'user', content: prompt }]
    chatPrompt = ''
    chatBusy = true
    chatError = ''
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: chatMessages })
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? 'Локальная модель Chat недоступна.')
      chatMessages = [...chatMessages, { role: 'assistant', content: payload.answer, sources: payload.sources }]
    } catch (error) {
      chatMessages = chatMessages.slice(0, -1)
      if (!chatPrompt) chatPrompt = prompt
      chatError = error instanceof Error ? error.message : 'Не удалось получить ответ.'
    } finally { chatBusy = false }
  }
</script>

<div class="shell">
  <aside class="roma-shell__sidebar">
    <div class="brand"><img src={logo} alt="Логотип RomaAI" /><span>RomaAI</span></div>
    <nav aria-label="Разделы RomaAI">
      {#each navItems as item}
        <button
          class:active={activeWorkspace === item.id}
          aria-current={activeWorkspace === item.id ? 'page' : undefined}
          onclick={() => (activeWorkspace = item.id)}
        >
          {item.label}
        </button>
      {/each}
    </nav>
    <div class="settings-slot">
      <button class:active={activeWorkspace === 'settings'} aria-current={activeWorkspace === 'settings' ? 'page' : undefined} onclick={() => (activeWorkspace = 'settings')}>Settings</button>
    </div>
  </aside>

  <main class="roma-shell__content">
    {#if activeWorkspace === 'products'}
      <Products />
    {:else if activeWorkspace === 'chat'}
      <section class="panel chat-panel">
        <div class="panel-heading">
          <div>
            <span class="eyebrow">ROMAAI · ЛАБОРАТОРНАЯ РАБОТА</span>
            <h1>Chat</h1>
            <p>{activeItem().description}</p>
          </div>
          <span class="service-badge">порт {location.port}</span>
        </div>
        <div class="chat-card">
          <div class="messages" aria-live="polite">
            {#if chatMessages.length === 0}<p class="empty-chat">Задайте вопрос — ответ вернётся в этой же вкладке.</p>{/if}
            {#each chatMessages as message}<article class:assistant={message.role === 'assistant'}><b>{message.role === 'assistant' ? 'Qwen' : 'Вы'}</b><span>{message.content}</span>
              {#if message.sources?.length}<small>Поиск по базе знаний · {message.sources.join(', ')}</small>{/if}
            </article>{/each}
            {#if chatError}<p role="alert">{chatError}</p>{/if}
          </div>
          <form onsubmit={(event) => { event.preventDefault(); void sendChat() }}>
            <input bind:value={chatPrompt} placeholder="Введите вопрос…" aria-label="Сообщение для Chat" />
            <button disabled={chatBusy || !chatPrompt.trim()}>{chatBusy ? 'Думаю…' : 'Отправить'}</button>
          </form>
        </div>
      </section>
    {:else if activeWorkspace === 'voice'}
      <Voice />
    {:else if activeWorkspace === 'foto'}
      <Foto />
    {:else if activeWorkspace === 'video'}
      <Video />
    {:else if activeWorkspace === 'settings'}
      <section class="panel settings-panel">
        <div class="settings-card">
          <span class="eyebrow">ROMAAI</span>
          <h1>Settings</h1>
          <p>Все сервисы подключены через Docker. Для Voice и записи в Video разрешите браузеру доступ к микрофону.</p>
          <p>Chat и Voice используют Qwen и поиск по базе знаний. Для распознавания речи используется Whisper, для озвучки — Piper. Foto работает с YOLO11n, Video — с Wav2Lip.</p>
        </div>
      </section>
    {/if}
  </main>
</div>

<style>
  @font-face { font-family: Archivo; src: url('./assets/Archivo-Variable.ttf'); font-display: swap; }
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; font-family: Archivo, Arial, sans-serif; background: #01031d; color: #e4e9f2; }
  :global(button), :global(input), :global(select) { font: inherit; }
  :global(.sr-only) { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .shell { display: grid; grid-template-columns: minmax(230px, min(27vw, 360px)) minmax(0, 1fr); width: 100%; height: 100dvh; overflow: hidden; background: #01031d; color: white; }
  aside { display: flex; height: 100%; width: min(27vw, 360px); min-width: 230px; flex-direction: column; background: linear-gradient(#061c55, #061544 50%, #32055e); }
  .brand { display: flex; align-items: center; gap: 16px; padding: 24px 28px; border-radius: 0 0 34px 0; background: #082b83; box-shadow: 0 12px 28px rgb(0 0 0 / 20%); font-size: 30px; font-weight: 500; }
  .brand img { width: 48px; height: 48px; object-fit: contain; }
  nav { display: flex; flex-direction: column; gap: 2px; margin-top: 12px; }
  nav button, .settings-slot button { border: 0; border-radius: 0 0 28px 0; padding: 16px 32px; text-align: left; color: rgb(255 255 255 / 90%); background: transparent; cursor: pointer; font-size: 24px; font-weight: 500; transition: background .16s, color .16s, box-shadow .16s; }
  nav button:hover, nav button.active { color: white; background: #071b56; box-shadow: inset 4px 0 0 #46a2ff; }
  .settings-slot { margin-top: auto; }
  .settings-slot button { width: 100%; border-radius: 28px 0 0 0; padding: 20px 32px; color: white; background: #0a3a9a; }
  .settings-slot button:hover, .settings-slot button.active { background: #124aaf; box-shadow: inset 0 0 0 2px #6eb8ff; }
  main { height: 100%; min-width: 0; overflow: hidden; }
  .panel { min-height: 100dvh; padding: clamp(24px, 4vw, 58px); background: #0d121c; }
  .panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; max-width: 1180px; margin: 0 auto 22px; }
  .eyebrow { color: #58a6ff; font-size: 12px; letter-spacing: .24em; }
  h1 { margin: 12px 0 8px; color: #f4f7ff; font-size: clamp(32px, 4vw, 50px); }
  .panel p { color: #a7b5cf; font-size: 16px; }
  .service-badge { border: 1px solid #285d48; border-radius: 999px; padding: 8px 13px; color: #8fe0bc; white-space: nowrap; }
  .chat-card { display: grid; grid-template-rows: 1fr auto; min-height: calc(100dvh - 180px); border: 1px solid #243b60; border-radius: 18px; background: #111827; overflow: hidden; }
  .messages { padding: 24px; overflow-y: auto; }
  .empty-chat { color: #8296b8; text-align: center; padding-top: 20vh; }
  article { display: grid; gap: 7px; max-width: 760px; margin: 0 0 18px auto; padding: 14px 18px; border-radius: 16px 16px 4px 16px; background: #173770; } article.assistant { margin: 0 auto 18px 0; border-radius: 16px 16px 16px 4px; background: #1a2841; } article b { color: #75b4ff; font-size: 13px; } article span { white-space: pre-wrap; line-height: 1.5; }
  form { display: flex; gap: 10px; padding: 16px; border-top: 1px solid #243b60; } form input { min-width: 0; flex: 1; padding: 12px 14px; border: 1px solid #385986; border-radius: 10px; background: #0b1730; color: white; } form button { padding: 10px 16px; border: 1px solid #4f91e8; border-radius: 10px; background: #1767dd; color: white; } form button:disabled { opacity: .45; }
  .chat-panel { max-width: 1320px; margin: 0 auto; }
  .settings-panel { display: grid; place-items: center; }
  .settings-card { width: min(680px, 100%); padding: 32px; border: 1px solid #5593ed4d; border-radius: 28px; background: #081b48; box-shadow: 0 20px 48px rgb(0 0 0 / 25%); }
  .settings-card p { color: #a7b5cf; line-height: 1.6; }
  @media (max-width: 760px) { .shell { grid-template-columns: 96px minmax(0, 1fr); } aside { width: 96px; min-width: 0; } .brand { justify-content: center; padding: 18px 10px; } .brand span, .settings-slot button, nav button { font-size: 0; } nav button, .settings-slot button { min-height: 60px; padding: 18px 10px; text-align: center; } nav button::after { content: '•'; font-size: 24px; } .panel-heading { display: block; } }
</style>
