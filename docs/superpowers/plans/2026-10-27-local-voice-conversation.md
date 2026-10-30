# Локальный голосовой разговор RomaWebUI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить в локальный чат RomaWebUI непрерывный режим разговора без ручной отправки распознанного текста.

**Architecture:** Контроллер в preload встроенного Open WebUI управляет микрофоном, определяет тишину и отслеживает завершение ответа Qwen. Он передаёт аудио и запросы на озвучивание через уже существующий мост `<webview> → renderer → main`; main-процесс выполняет локальное распознавание и Windows SAPI. Контроллер вставляет распознанную фразу в текущий чат, отправляет её и после завершения ответа снова включает микрофон.

**Tech Stack:** Electron, Svelte, TypeScript, MediaRecorder/Web Audio API, Open WebUI Whisper endpoint, Windows SpeechSynthesizer.

**Spec:** `docs/superpowers/specs/2026-10-27-local-voice-conversation-design.md`

## Global Constraints

- Используются только локальные Whisper, Ollama и голоса Windows; облачные STT/TTS и API-ключи не добавляются.
- Режим запускается и выключается кнопкой `Voice mode` или Escape.
- Запись завершается после тишины; запись аудио на диск не допускается.
- Обычная диктовка и `Read Aloud` должны продолжать работать.

## Review Focus

- Тишина до первой речи не должна отправлять пустой запрос — Task 2.
- Ошибка микрофона или Whisper должна показать статус и вернуть кнопку в выключенное состояние — Task 2.
- Длинный или потоковый ответ не должен быть озвучен дважды — Task 3.
- Повторное нажатие или Escape во время записи/озвучивания должны полностью остановить режим — Task 1 и Task 2.
- Изменение разметки Open WebUI не должно отправить ответ пользователя вместо ответа Qwen — Task 3.

---

### Task 1: Локальные команды голоса в main-процессе

**Files:**
- Modify: `src/main/index.ts:1871-2025`
- Modify: `src/preload/index.ts:185-191`
- Test: `tests/voice.test.mjs`

**Interfaces:**
- Produces: `transcribeConversationAudio(audio: ArrayBuffer, token?: string): Promise<{ text?: string }>` через `electronAPI.transcribeVoice`.
- Produces: `speakText(text: string): Promise<{ spoken: boolean }>` и `stopSpeaking(): Promise<void>`.
- Consumes: существующий endpoint `/api/v1/audio/transcriptions` и сохранённый токен Open WebUI.

- [ ] **Step 1: Write the failing test**

```js
assert.match(main, /ipcMain\.handle\('voice:transcribe'/)
assert.match(main, /ipcMain\.handle\('speech:stop'/)
assert.match(preload, /transcribeVoice/)
assert.match(preload, /stopSpeaking/)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voice.test.mjs`
Expected: FAIL because the conversation bridge and stop handler do not exist.

- [ ] **Step 3: Implement the bridge and cancellable local speech**

Extract the current transcription request into the named helper, add `voice:transcribe` as its IPC entry point, and retain a single Windows speech child process so `speech:stop` can end it before a new listening turn.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/voice.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/preload/index.ts tests/voice.test.mjs
git commit -m "feat: add local voice conversation IPC"
```

### Task 2: Контроллер записи до тишины в guest preload

**Files:**
- Modify: `src/preload/content-preload.ts:50-115`
- Test: `tests/voice.test.mjs`

**Interfaces:**
- Consumes: `window.electronAPI.send({ type: 'voice:transcribe', audio })` from Task 1’s renderer relay.
- Produces: `toggleVoiceConversation(): Promise<void>` and `stopVoiceConversation(): void`.
- Produces: visible status overlay with `Слушаю`, `Распознаю`, `Думаю`, `Говорю` and error state.

- [ ] **Step 1: Write the failing test**

```js
assert.match(contentPreload, /toggleVoiceConversation/)
assert.match(contentPreload, /MediaRecorder/)
assert.match(contentPreload, /SILENCE_DURATION_MS/)
assert.match(contentPreload, /voice:transcribe/)
assert.match(contentPreload, /Говорю/)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voice.test.mjs`
Expected: FAIL because the continuous recorder does not exist.

- [ ] **Step 3: Implement the recording state machine**

Use an `AnalyserNode` RMS threshold and a 1200 ms trailing-silence timer. Ignore silence before any speech; on valid audio, stop tracks, call the Task 1 bridge, and inject the resulting phrase into the chat’s editable element without storing it on disk. Make a capture-phase handler replace only the local `Voice mode` control and bind Escape to shutdown.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/voice.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/preload/content-preload.ts tests/voice.test.mjs
git commit -m "feat: add silence-driven voice conversation"
```

### Task 3: Автоотправка и озвучивание ответа Qwen

**Files:**
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte:205-252`
- Modify: `src/preload/content-preload.ts:50-190`
- Test: `tests/voice.test.mjs`

**Interfaces:**
- Consumes: `voice:transcribe`, `speech:speak`, and `speech:stop` from Task 1.
- Consumes: state methods from Task 2.
- Produces: one automatic chat send per recognized phrase and one speech request per completed assistant message.

- [ ] **Step 1: Write the failing test**

```js
assert.match(content, /requestData\.type === 'voice:transcribe'/)
assert.match(content, /requestData\.type === 'speech:speak'/)
assert.match(contentPreload, /waitForAssistantResponse/)
assert.match(contentPreload, /lastSpokenMessageId/)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voice.test.mjs`
Expected: FAIL because the generic relay does not return conversation results.

- [ ] **Step 3: Implement chat turn orchestration**

Route promise-based voice requests through `webview:send`. Populate the active chat composer and trigger its send action. Observe the newest assistant response, wait until its Read Aloud control appears, speak only its message body once, then restart the recorder if the mode remains active. Route cancellation to `speech:stop`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/voice.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/components/Main/Connections/Content.svelte src/preload/content-preload.ts tests/voice.test.mjs
git commit -m "feat: complete local voice conversation loop"
```

### Task 4: Полная проверка локального сценария

**Files:**
- Modify: `tests/voice.test.mjs`

**Interfaces:**
- Consumes: completed implementation from Tasks 1–3.
- Produces: verification evidence for local transcription, answer playback, and graceful cancellation.

- [ ] **Step 1: Add regression assertions for the complete turn**

```js
assert.match(contentPreload, /startListening\(\)/)
assert.match(contentPreload, /stopVoiceConversation\(\)/)
assert.match(main, /speech:stop/)
```

- [ ] **Step 2: Run focused tests**

Run: `node --test tests/voice.test.mjs`
Expected: PASS.

- [ ] **Step 3: Run project verification and a manual conversation turn**

Run: `node --test tests/*.test.mjs && npm run typecheck:node && npx electron-vite build && git diff --check`
Expected: all tests pass, build succeeds, no whitespace errors; in the running app the state progresses `Слушаю → Распознаю → Думаю → Говорю → Слушаю`.

- [ ] **Step 4: Commit**

```bash
git add tests/voice.test.mjs
git commit -m "test: cover local voice conversation flow"
```

## Self-Review

- Spec coverage: Tasks 1–3 implement local STT, local TTS, auto-send, answer detection, status indication, cancellation, and preservation of existing controls. Task 4 verifies the stated conversation cycle.
- Step scan: each task starts with a specific failing check, defines exact interfaces, and ends with a concrete verification command.
- Type consistency: the guest requests `voice:transcribe`, `speech:speak`, and `speech:stop`; the renderer relays those names and the main process exposes matching IPC handlers.
- Review focus: each listed failure condition is assigned to a concrete test task.
- Proportion: the plan records interfaces and checks without duplicating the implementation bodies.
