# Встроенные в чат зрение и голос Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перенести распознавание фото YOLO и управление «Моим голосом» из отдельных окон в текущий чат RomaWebUI.

**Architecture:** `content-preload.ts` остаётся единственным адаптером DOM локального Open WebUI: он добавляет элементы управления к существующему композитору и формирует визуальные сообщения чата. Нативный процесс Electron продолжает быть границей доступа к F5 и локальным сервисам; YOLO получает файл только на loopback.

**Tech Stack:** Electron, TypeScript preload, DOM API, локальные FastAPI-сервисы YOLO и F5-TTS, Node test runner.

**Spec:** `docs/superpowers/specs/2026-10-30-chat-native-vision-voice-design.md`

## Global Constraints

- Фото передаётся только `127.0.0.1:8092/detect` и не отправляется в Ollama или интернет.
- Пользователь может отправить изображение без текста; результат — исходник в сообщении пользователя и размеченная копия с количеством объектов в ответе.
- Микрофон, Piper и F5 остаются встроенными у поля чата; голосовой образец требует явного согласия.
- Не изменять пользовательские чаты, базу знаний, Docker-контейнеры или существующие несвязанные изменения.

## Review Focus

- У пользователя открыт не чат: элементы управления не должны появляться в случайной форме или ломать экран.
- YOLO недоступен или ещё не установлен: показать понятный статус, не отправлять файл в модель.
- На фото нет объектов: вернуть размеченную копию и сообщение с нулевым количеством, без ошибки.
- Один и тот же DOM обновляется Open WebUI: повторный observer не должен дублировать панель и сообщения.
- F5 не выбран либо временно не отвечает: разговорный режим продолжает использовать Piper.

---

### Task 1: Фото как сообщение текущего чата

**Files:**
- Modify: `src/preload/content-preload.ts`
- Modify: `tests/vision-ui.test.mjs`

**Interfaces:**
- Consumes: `POST http://127.0.0.1:8092/detect` with multipart `image` and response `{ detections, imageBase64, device }`.
- Produces: `attachChatVisionControl(): void`, which attaches one image picker to the active chat composer and renders user/assistant vision messages.

- [ ] **Step 1: Write the failing test**

Add assertions that the preload has a file input accepting `image/*`, sends it to `/detect`, renders original and annotated image, and groups detections by label into a Russian count summary.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/vision-ui.test.mjs`

Expected: FAIL because the current chat preload has no photo control or vision-message renderer.

- [ ] **Step 3: Implement `attachChatVisionControl()` in `src/preload/content-preload.ts`**

Attach exactly one accessible photo button to the current composer area. On selection, render a local user photo card, call loopback YOLO, then render a RomaWebUI response card with `data:image/png;base64,...` and Russian plural/count text. Use a mutation observer to reattach only after the composer is replaced.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/vision-ui.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

Do not create a commit if the baseline remains user-dirty; record this ruling in the SDD ledger.

### Task 2: Голосовая панель у поля чата

**Files:**
- Modify: `src/preload/content-preload.ts`
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte`
- Modify: `tests/voice-studio.test.mjs`

**Interfaces:**
- Consumes: existing guest bridge events `getF5Settings`, `f5Speak`, `speech:speak`, `voice:transcribe`.
- Produces: `attachChatVoiceSettings(): void`, one compact panel at the composer with Piper/F5 status and a button that opens the local file/consent route only when needed.

- [ ] **Step 1: Write the failing test**

Add assertions that the preload creates one chat-local voice panel, reads F5 settings through the bridge, and that `Content.svelte` routes any new narrow voice bridge event without passing a raw request object as the text.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voice-studio.test.mjs`

Expected: FAIL because settings are available only through the dedicated Voice Studio window.

- [ ] **Step 3: Implement the compact chat voice control**

Use the existing microphone for turn-taking. Add an accessible adjacent control that reports the active voice and exposes only the needed action: manage a voice sample or return to Piper. Preserve Piper fallback for every F5 failure and prevent duplicate controls after guest DOM rerenders.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/voice-studio.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

Do not create a commit if the baseline remains user-dirty; record this ruling in the SDD ledger.

### Task 3: Integrated chat verification

**Files:**
- Modify: `README.md`
- Test: `tests/vision-ui.test.mjs`
- Test: `tests/voice-studio.test.mjs`

**Interfaces:**
- Consumes: chat-local controls from Tasks 1 and 2.
- Produces: documented user flow and regression coverage for reattachment/no-object/F5-fallback cases.

- [ ] **Step 1: Write failing regression assertions**

Cover no-object result text, one-control-only marker, and explicit Piper fallback in the combined chat path.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/vision-ui.test.mjs tests/voice-studio.test.mjs`

Expected: FAIL until the combined chat paths are complete.

- [ ] **Step 3: Add concise README instructions**

Document: attach a photo directly in a chat; the next RomaWebUI message contains the annotated image and counts; use the microphone and voice control at the same composer.

- [ ] **Step 4: Run full verification**

Run: `node --test tests/local-services.test.mjs tests/yolo-service.test.mjs tests/vision-ui.test.mjs tests/f5-service.test.mjs tests/voice-studio.test.mjs && npm run typecheck:node && npx electron-vite build && git diff --check`

Expected: all tests pass, type-check exits 0, production build exits 0, and diff check reports no whitespace errors.

- [ ] **Step 5: Commit**

Do not create a commit if the baseline remains user-dirty; record this ruling in the SDD ledger.

## Self-review

- Spec coverage: Task 1 implements the no-text photo exchange; Task 2 moves voice controls to the chat; Task 3 checks the error/re-render cases and documents both flows.
- Type consistency: Task 1 consumes the existing YOLO response shape; Task 2 uses the existing bridge event names rather than expanding raw IPC access.
- Review focus: each listed input condition is assigned respectively to Task 1, Task 1, Task 1, Task 1/2, and Task 2/3 tests.
- Proportion: three tasks match the two coupled user-facing flows without rewriting the upstream Open WebUI frontend.
