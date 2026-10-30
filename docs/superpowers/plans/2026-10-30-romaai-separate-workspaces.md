# RomaAI Separate Workspaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the browser-first Open WebUI shell with a RomaAI desktop shell that has independent Chat, Voice, Foto and Settings workspaces.

**Architecture:** Keep the existing local Open WebUI webview alive as the Chat workspace so its authenticated session, RAG and fixed Qwen model remain intact. Add a Svelte RomaAI shell and three local workspaces: Voice communicates with the existing webview through a request/reply bridge so it reuses the real chat and RAG path; Foto calls the local YOLO service directly; Settings embeds the existing desktop settings component.

**Tech Stack:** Electron, Svelte 5, TypeScript, Tailwind utility classes, existing local Open WebUI webview, Web Audio API, MediaRecorder, F5-TTS, Piper and YOLO HTTP services.

**Spec:** `docs/superpowers/specs/2026-10-30-romaai-separate-workspaces-design.md`

## Global Constraints

- Keep one fixed local Qwen model; do not add a model selector.
- Keep all local services local: Ollama/Open WebUI, YOLO, F5-TTS/Piper and saved voice samples must not need an external service.
- Do not open a browser or a separate Electron window from Chat, Voice or Foto navigation.
- Voice must not show a transcript or model text; it uses only a reactive state circle and short human-readable status/errors.
- Foto handles local image files only and returns an annotated image plus object count/classes.
- Preserve the existing authenticated webview conversation path so RAG remains available in Chat and Voice.

## Review Focus

- A webview that is still loading when Voice sends a turn must leave the circle in a recoverable error/ready state rather than spin forever; test in Task 4.
- A user who denies microphone permission must see a short retryable message with no raw browser error; test in Task 4.
- A silent or too-short recording must return the Voice screen to listening/ready without sending an empty turn; test in Task 4.
- A photo with no YOLO detections must render the original annotated response area and a zero-object message; test in Task 3.
- Switching away from Chat and back must retain the existing webview/session instead of recreating it; test in Task 2.

---

## File structure

- Create `src/renderer/src/lib/roma/workspaces.ts`: workspace identifiers, navigation definitions and display labels shared by shell/components/tests.
- Create `src/renderer/src/lib/roma/voice-turn-bridge.ts`: request/reply contract between the host renderer and embedded local webview.
- Create `src/renderer/src/lib/components/RomaShell.svelte`: shared RomaAI frame, logo panel and persistent left navigation.
- Create `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`: no-transcript microphone flow, pulse visual, local voice-sample management and playback.
- Create `src/renderer/src/lib/components/RomaFotoWorkspace.svelte`: local image selection/drop and YOLO result panel.
- Modify `src/renderer/src/lib/components/Main.svelte`: own active workspace, retain Connections while showing one RomaAI workspace at a time.
- Modify `src/renderer/src/lib/components/Main/Connections.svelte` and `src/renderer/src/lib/components/Main/Connections/Content.svelte`: keep the webview mounted, hide it outside Chat, and forward Voice turn requests/replies.
- Modify `src/preload/content-preload.ts`: implement the guest-side host voice-turn event with the existing DOM composer and assistant-response observer.
- Modify `src/preload/index.ts`: expose narrow Vision/F5 status/install APIs needed by in-window workspaces.
- Modify `src/renderer/src/lib/browser-first.mjs`: apply RomaAI-compatible local chat chrome CSS and remove old floating Vision/Voice launch controls.
- Modify `src/renderer/src/lib/components/Main/Settings.svelte` only if it needs a compact embedded mode.
- Create `tests/roma-shell.test.mjs`, `tests/roma-voice-workspace.test.mjs` and `tests/roma-foto-workspace.test.mjs`; update `tests/browser-first-ui.test.mjs`, `tests/vision-ui.test.mjs` and `tests/voice-studio.test.mjs` for the in-window paths.

### Task 1: Define the renderer workspace and bridge contracts

**Files:**
- Create: `src/renderer/src/lib/roma/workspaces.ts`
- Create: `src/renderer/src/lib/roma/voice-turn-bridge.ts`
- Create: `tests/roma-shell.test.mjs`

**Interfaces:**
- Produces `type RomaWorkspace = 'chat' | 'voice' | 'foto' | 'settings'` and `ROMA_NAV_ITEMS`.
- Produces `requestVoiceTurn(text: string): Promise<{ text: string }>` and `bindVoiceTurnWebview(send: (request: VoiceTurnRequest) => void): () => void`.
- Consumes no new application APIs.

- [ ] **Step 1: Write the failing workspace-contract tests**

```js
assert.match(source, /'chat' \| 'voice' \| 'foto' \| 'settings'/)
assert.match(source, /ROMA_NAV_ITEMS/)
assert.match(bridge, /requestVoiceTurn/)
assert.match(bridge, /roma:voice-turn/)
assert.match(bridge, /roma:voice-turn-result/)
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/roma-shell.test.mjs`

Expected: FAIL because the Roma workspace modules do not exist.

- [ ] **Step 3: Implement `RomaWorkspace`, `ROMA_NAV_ITEMS`, and the bounded Voice request/reply bridge**

Use a generated request id, a 180-second timeout, and a cleanup function that removes every event listener. The result event must be able to carry either `{ text }` or a concise `{ error }`.

- [ ] **Step 4: Run the workspace-contract tests**

Run: `node --test tests/roma-shell.test.mjs`

Expected: PASS.

### Task 2: Build the persistent RomaAI shell and preserve the chat webview

**Files:**
- Create: `src/renderer/src/lib/components/RomaShell.svelte`
- Modify: `src/renderer/src/lib/components/Main.svelte`
- Modify: `src/renderer/src/lib/components/Main/Connections.svelte`
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte`
- Modify: `src/renderer/src/lib/browser-first.mjs`
- Modify: `tests/roma-shell.test.mjs`
- Modify: `tests/browser-first-ui.test.mjs`

**Interfaces:**
- Consumes `RomaWorkspace` and `ROMA_NAV_ITEMS` from Task 1.
- Produces `RomaShell` props `{ activeWorkspace: RomaWorkspace, onSelectWorkspace: (workspace: RomaWorkspace) => void }`.
- Produces `Content` prop `isChatWorkspace: boolean`; it keeps the local `<webview>` mounted while only making it visible in Chat.

- [ ] **Step 1: Extend the failing shell tests**

```js
assert.match(main, /activeWorkspace.*'chat'/s)
assert.match(shell, /RomaAI/)
assert.match(shell, /Chat/)
assert.match(shell, /Voice/)
assert.match(shell, /Foto/)
assert.match(shell, /Settings/)
assert.match(content, /isChatWorkspace/)
assert.doesNotMatch(content, /openVision\?\./)
assert.doesNotMatch(content, /openVoiceStudio\?\./)
```

- [ ] **Step 2: Run the shell tests to verify they fail**

Run: `node --test tests/roma-shell.test.mjs tests/browser-first-ui.test.mjs`

Expected: FAIL because the shell and in-window visibility contract do not yet exist.

- [ ] **Step 3: Implement `RomaShell.svelte` and wire it in `Main.svelte`**

Render the wide blue-to-purple left column and rounded brand/settings panels from the approved reference. Keep `Connections` mounted inside a hidden-but-live Chat layer; place Voice, Foto and Settings as sibling workspace layers selected by `activeWorkspace`.

- [ ] **Step 4: Add `isChatWorkspace` through Connections and Content**

Hide, rather than destroy, the chat webview when another workspace is active. Update local injected CSS to suppress Open WebUI navigation/chrome that duplicates the new RomaAI navigation, but do not hide message content, composer or assistant controls.

- [ ] **Step 5: Remove the legacy floating `Зрение` and `Голос` buttons**

Do not call `openVision` or `openVoiceStudio` from the browser-first Chat content; those old secondary windows remain unused by the new navigation.

- [ ] **Step 6: Run the shell tests**

Run: `node --test tests/roma-shell.test.mjs tests/browser-first-ui.test.mjs`

Expected: PASS.

### Task 3: Move local object detection into the Foto workspace

**Files:**
- Create: `src/renderer/src/lib/components/RomaFotoWorkspace.svelte`
- Modify: `src/preload/index.ts`
- Modify: `tests/roma-foto-workspace.test.mjs`
- Modify: `tests/vision-ui.test.mjs`

**Interfaces:**
- Consumes `window.electronAPI.getVisionStatus(): Promise<{ ready?: boolean; installNeeded?: boolean; error?: string }>` and `installVision(): Promise<...>`.
- Produces `RomaFotoWorkspace` with no props; it fetches `POST http://127.0.0.1:8092/detect` using `FormData` key `image`.

- [ ] **Step 1: Write the failing Foto tests**

```js
assert.match(workspace, /Перетащите изображение/)
assert.match(workspace, /FormData/)
assert.match(workspace, /127\.0\.0\.1:8092\/detect/)
assert.match(workspace, /imageBase64/)
assert.match(workspace, /YOLO не обнаружил объектов/)
assert.match(preload, /getVisionStatus/)
assert.match(preload, /installVision/)
```

- [ ] **Step 2: Run the Foto tests to verify they fail**

Run: `node --test tests/roma-foto-workspace.test.mjs tests/vision-ui.test.mjs`

Expected: FAIL because the in-window Foto API and component do not exist.

- [ ] **Step 3: Expose the narrow Vision status/install APIs**

Map `getVisionStatus` to `vision:status` and `installVision` to `vision:install`; do not expose filesystem or process APIs to the renderer.

- [ ] **Step 4: Implement `RomaFotoWorkspace.svelte`**

Support a single selected/dropped image, local status/install, a single Analyze action, annotated returned image, grouped object count/classes and the no-detections state. Use the RomaAI dark purple surface styling and human-readable failures only.

- [ ] **Step 5: Run the Foto tests**

Run: `node --test tests/roma-foto-workspace.test.mjs tests/vision-ui.test.mjs`

Expected: PASS.

### Task 4: Build the transcript-free Voice workspace and connect it to the real chat

**Files:**
- Create: `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/lib/components/Main/Connections.svelte`
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte`
- Modify: `src/preload/content-preload.ts`
- Create: `tests/roma-voice-workspace.test.mjs`
- Modify: `tests/voice-studio.test.mjs`

**Interfaces:**
- Consumes `requestVoiceTurn(text)` from Task 1.
- Consumes `window.electronAPI.transcribeVoice(audio, token?, mimeType?)`, `getF5Status`, `installF5`, `getF5Voices`, `uploadF5Voice`, `setF5Voice`, `deleteF5Voice`, `f5Speak`, `speakText`, and `stopSpeaking`.
- Produces guest event `{ type: 'roma:voice-turn', requestId: string, text: string }` and guest reply `{ type: 'roma:voice-turn-result', requestId: string, text?: string, error?: string }`.

- [ ] **Step 1: Write failing Voice UI and bridge tests**

```js
assert.match(workspace, /MediaRecorder/)
assert.match(workspace, /AudioContext/)
assert.match(workspace, /data-voice-phase/)
assert.match(workspace, /pulse/)
assert.doesNotMatch(workspace, /{transcript}/)
assert.match(workspace, /uploadF5Voice/)
assert.match(contentPreload, /roma:voice-turn/)
assert.match(contentPreload, /roma:voice-turn-result/)
assert.match(content, /roma:voice-turn-result/)
```

- [ ] **Step 2: Run the Voice tests to verify they fail**

Run: `node --test tests/roma-voice-workspace.test.mjs tests/voice-studio.test.mjs`

Expected: FAIL because the renderer Voice workspace and host/guest turn protocol do not exist.

- [ ] **Step 3: Expose narrow F5 lifecycle methods in the main preload**

Add `getF5Status` and `installF5`, mapped only to existing `f5:status` and `f5:install` handlers. Keep F5 samples local and retain the existing consent requirement before an upload.

- [ ] **Step 4: Implement the host/guest Voice turn path**

`Content.svelte` listens for Task 1's host request, forwards it only to the active local webview, and resolves the matching reply. In `content-preload.ts`, reuse `setChatComposerText` and `waitForAssistantResponse` to submit the text to the authenticated local chat, then send the assistant text or concise failure back to the host. Refactor existing internal helpers so the old embedded voice toggle continues to work and does not double-speak.

- [ ] **Step 5: Implement `RomaVoiceWorkspace.svelte`**

Use MediaRecorder and an analyser to drive the circle scale while listening. Auto-stop after the existing silence threshold, call transcription, call `requestVoiceTurn`, synthesize with the selected F5 sample (Piper fallback), and animate the circle from the output audio analyser while speaking. Render only the visual circle, record/stop action, optional voice-sample manager and short state/error copy; never render transcript or assistant answer text.

- [ ] **Step 6: Add Voice error/recovery tests**

Cover denied microphone, empty transcription, a pending webview timeout, no saved F5 voice (Piper fallback), and cleanup of tracks/audio URLs when the workspace is left.

- [ ] **Step 7: Run the Voice tests**

Run: `node --test tests/roma-voice-workspace.test.mjs tests/voice-studio.test.mjs`

Expected: PASS.

### Task 5: Embed settings and complete end-to-end verification

**Files:**
- Modify: `src/renderer/src/lib/components/Main/Settings.svelte`
- Modify: `src/renderer/src/lib/components/Main.svelte`
- Modify: `src/renderer/src/app.css`
- Modify: `tests/roma-shell.test.mjs`
- Modify: `tests/voice-studio.test.mjs`
- Modify: `tests/vision-ui.test.mjs`

**Interfaces:**
- Consumes the four workspace components from Tasks 2–4.
- Produces the production RomaAI start screen with `chat` selected by default.

- [ ] **Step 1: Write final integration assertions**

```js
assert.match(main, /activeWorkspace.*'chat'/s)
assert.match(main, /RomaVoiceWorkspace/)
assert.match(main, /RomaFotoWorkspace/)
assert.match(main, /Settings/)
assert.doesNotMatch(main, /openInBrowser/)
```

- [ ] **Step 2: Run the integration tests to verify current gaps**

Run: `node --test tests/roma-shell.test.mjs tests/roma-voice-workspace.test.mjs tests/roma-foto-workspace.test.mjs`

Expected: FAIL until all workspace layers are wired and settings has an embedded presentation mode.

- [ ] **Step 3: Add a compact embedded Settings mode and finish shell styling**

Reuse existing settings controls inside the RomaAI workspace instead of a modal. Remove browser-first styling that conflicts with the shell, preserve the normal startup/error state, and make the global background match the approved blue-black palette.

- [ ] **Step 4: Run targeted verification**

Run: `node --test tests/roma-shell.test.mjs tests/roma-voice-workspace.test.mjs tests/roma-foto-workspace.test.mjs tests/browser-first-ui.test.mjs tests/vision-ui.test.mjs tests/voice-studio.test.mjs`

Expected: PASS.

- [ ] **Step 5: Run build and source hygiene checks**

Run: `npx svelte-check --tsconfig ./tsconfig.json && npx electron-vite build && git diff --check`

Expected: all commands exit 0; any pre-existing non-fatal warnings are recorded separately and no new errors appear.

## Self-review

- **Spec coverage:** Tasks 2–5 cover the four workspaces, shell styling, no extra browser/window, local services, fixed model and error behavior. Task 4 covers voice sample/F5-TTS and no visible transcript; Task 3 covers YOLO image results.
- **Step scan:** Each task starts from a failing test, names the exact files/interfaces, then verifies its deliverable independently.
- **Type consistency:** `RomaWorkspace`, `isChatWorkspace`, `requestVoiceTurn`, `roma:voice-turn` and `roma:voice-turn-result` are defined once and reused across the dependent tasks.
- **Review focus:** each listed failure mode is assigned to Task 2, 3 or 4 tests.
- **Proportion:** the plan records boundaries and bridge contracts without prescribing component internals or duplicating source code.
