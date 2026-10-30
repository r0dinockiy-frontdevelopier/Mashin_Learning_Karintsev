# YOLO and F5-TTS Local Services Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add local YOLO vision and opt-in F5-TTS voice cloning to RomaWebUI without changing the existing Qwen, RAG, Whisper, or Piper workflow.

**Architecture:** Two Python services bind only to `127.0.0.1`: a YOLO image-analysis service and an F5-TTS synthesis service. The development launcher starts each on demand, and Electron/webview UI calls their HTTP APIs. Piper remains the default assistant voice; F5-TTS is used only after a user selects a locally stored authorised reference voice.

**Tech Stack:** Electron, TypeScript/Svelte, Node.js HTTP launchers, Python 3.12, Ultralytics YOLO, PyTorch CUDA, F5-TTS, browser `fetch`/`FormData`.

**Spec:** `docs/superpowers/specs/2026-10-29-yolo-f5-local-services-design.md`

## Global Constraints

- Run every service only on `127.0.0.1`; no external inference or network publication.
- Use the NVIDIA GPU when CUDA is available and fall back to CPU without crashing the desktop app.
- Do not auto-download or load F5-TTS at ordinary RomaWebUI startup; install/start on first explicit voice-cloning action.
- Use a compact YOLO checkpoint by default; do not make video/image generation, lip sync, Flux, or Fish Speech part of this work.
- Preserve Piper as the default read-aloud engine and preserve all existing Qwen/RAG/Whisper behaviour.
- Store user voice samples locally and expose deletion in the UI.

## Review Focus

- A malformed or non-image upload must return a 4xx JSON error, never terminate the YOLO process — Task 2.
- CUDA absent, unsupported, or out of memory must return `device: "cpu"` and a clear warning — Tasks 2 and 4.
- A user must not be able to reach either service through LAN interfaces — Tasks 1 and 4.
- F5 synthesis without an explicitly selected reference sample must be rejected instead of silently cloning/defaulting — Task 4.
- A long audio/text request must time out cleanly and leave no partial audio files — Task 4.

---

### Task 1: Service lifecycle and local-only launcher

**Files:**
- Create: `scripts/local-service.mjs`
- Modify: `scripts/dev.mjs`
- Modify: `tests/voice.test.mjs`
- Create: `tests/local-services.test.mjs`

**Interfaces:**
- Produces `ensureLocalService({ name, script, port, healthPath }): Promise<{ port: number }>` for the launcher.
- Produces `isLoopbackOnly(host: string): boolean` for service tests.
- Consumes the existing `npm run dev` startup sequence.

- [ ] **Step 1: Write failing lifecycle tests**

Test `isLoopbackOnly` for `127.0.0.1` accepted and `0.0.0.0`, `localhost`/LAN addresses rejected as bind targets. Test that the launcher configuration declares YOLO and F5 service health endpoints without making F5 part of the initial startup set.

- [ ] **Step 2: Run lifecycle tests to verify they fail**

Run: `node --test tests/local-services.test.mjs`

Expected: FAIL because `local-service.mjs` and the service declarations do not exist.

- [ ] **Step 3: Implement `ensureLocalService()` in `scripts/local-service.mjs`**

Use `spawn(process.execPath, [script])`, poll `/health` with a bounded timeout, and inherit only the explicit loopback port. Return an actionable error when a service exits or fails health checking.

- [ ] **Step 4: Add launcher declarations in `scripts/dev.mjs`**

Start only the lightweight YOLO service at startup after the existing backend is healthy; register F5-TTS as lazy, started by Electron when its UI is opened. Keep existing Piper lifecycle unchanged.

- [ ] **Step 5: Run lifecycle tests to verify they pass**

Run: `node --test tests/local-services.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/local-service.mjs scripts/dev.mjs tests/local-services.test.mjs tests/voice.test.mjs
git commit -m "feat: add local service lifecycle"
```

### Task 2: YOLO local detection API

**Files:**
- Create: `scripts/yolo-service.py`
- Create: `scripts/yolo-bootstrap.py`
- Create: `tests/yolo-service.test.mjs`
- Modify: `scripts/local-service.mjs`

**Interfaces:**
- Consumes `POST /detect` multipart `image` file.
- Produces `{ device: "cuda" | "cpu", detections: Array<{ label: string, confidence: number, box: [number, number, number, number] }>, imageBase64: string, warning?: string }`.
- Produces `GET /health -> { ready: boolean, device: "cuda" | "cpu", model: string }`.

- [ ] **Step 1: Write failing API contract tests**

Add static/API tests for a loopback `GET /health`, multipart `POST /detect`, compact default `yolo11n.pt`, response bounding boxes and a 400 JSON response for an empty/non-image request.

- [ ] **Step 2: Run YOLO tests to verify they fail**

Run: `node --test tests/yolo-service.test.mjs`

Expected: FAIL because the YOLO service is absent.

- [ ] **Step 3: Implement `scripts/yolo-bootstrap.py`**

Create a dedicated `vision-python` environment under `%APPDATA%\\open-webui`, install pinned CPU/CUDA-compatible dependencies only on first use, and return progress events for the desktop UI. Do not modify the Open WebUI Python environment.

- [ ] **Step 4: Implement `scripts/yolo-service.py`**

Load `yolo11n.pt` lazily. Detect CUDA with `torch.cuda.is_available()`, catch CUDA/OOM inference failures once and retry on CPU. Validate files with Pillow, render labelled boxes into a PNG, and delete temporary uploads in `finally`.

- [ ] **Step 5: Run YOLO tests to verify they pass**

Run: `node --test tests/yolo-service.test.mjs`

Expected: PASS.

- [ ] **Step 6: Manual GPU/CPU smoke check**

Run: `python scripts/yolo-service.py` through its dedicated environment, then upload a known image to `/detect`.

Expected: a valid JSON result with a returned annotated image and `device` value.

- [ ] **Step 7: Commit**

```bash
git add scripts/yolo-service.py scripts/yolo-bootstrap.py scripts/local-service.mjs tests/yolo-service.test.mjs
git commit -m "feat: add local YOLO vision service"
```

### Task 3: RomaWebUI Vision screen

**Files:**
- Create: `src/renderer/src/lib/components/Vision.svelte`
- Modify: `src/renderer/src/lib/components/Main.svelte`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/preload/content-preload.ts`
- Modify: `tests/vision-ui.test.mjs`

**Interfaces:**
- Consumes the Task 2 `/health` and `/detect` contracts.
- Produces a desktop route/panel named `Зрение`.
- Produces `window.electronAPI.visionStatus(): Promise<VisionHealth>` and `window.electronAPI.detectImage(filePath: string): Promise<DetectionResult>` for desktop-originated files.

- [ ] **Step 1: Write failing UI contract tests**

Assert that the vision panel offers image upload, camera capture, processing state, annotated result image, detection list, and a readable GPU/CPU indicator. Assert that user-visible UI labels are Russian.

- [ ] **Step 2: Run UI tests to verify they fail**

Run: `node --test tests/vision-ui.test.mjs`

Expected: FAIL because the panel and IPC types are absent.

- [ ] **Step 3: Implement `Vision.svelte`**

Use a file input plus `navigator.mediaDevices.getUserMedia()` for a still camera frame. Disable the run button while a request is active, render the returned annotated image, and show an in-context error instead of a raw stack trace.

- [ ] **Step 4: Register the screen and desktop bridge**

Add the navigation entry, local service status call, and file forwarding. Do not expose arbitrary filesystem paths to the webview; accept only an Electron-selected file or in-memory browser blob.

- [ ] **Step 5: Run UI tests to verify they pass**

Run: `node --test tests/vision-ui.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/lib/components/Vision.svelte src/renderer/src/lib/components/Main.svelte src/main/index.ts src/preload/index.ts src/preload/content-preload.ts tests/vision-ui.test.mjs
git commit -m "feat: add YOLO vision panel"
```

### Task 4: Opt-in F5-TTS local voice-cloning API

**Files:**
- Create: `scripts/f5-tts-bootstrap.py`
- Create: `scripts/f5-tts-service.py`
- Create: `tests/f5-service.test.mjs`
- Modify: `scripts/local-service.mjs`
- Modify: `scripts/dev.mjs`

**Interfaces:**
- Consumes `POST /voices` multipart `{ audio, transcript? }`.
- Produces `GET /voices -> Array<{ id: string, name: string, durationSeconds: number }>` and `DELETE /voices/:id`.
- Consumes `POST /speak` JSON `{ text: string, voiceId: string }`.
- Produces `audio/wav` or a concise JSON error.
- Produces `GET /health -> { ready: boolean, installed: boolean, device: "cuda" | "cpu", warning?: string }`.

- [ ] **Step 1: Write failing F5 API tests**

Cover a missing voice ID, invalid audio, successful local sample metadata, deletion, `/speak` request validation, loopback bind, and timeout cleanup contract.

- [ ] **Step 2: Run F5 tests to verify they fail**

Run: `node --test tests/f5-service.test.mjs`

Expected: FAIL because the F5 service and bootstrap do not exist.

- [ ] **Step 3: Implement `scripts/f5-tts-bootstrap.py`**

Create `%APPDATA%\\open-webui\\f5-python`, install the F5 package and compatible PyTorch build only after a user starts F5 setup, and report CUDA/CPU availability. Never install into the Piper/Open WebUI environment.

- [ ] **Step 4: Implement `scripts/f5-tts-service.py`**

Bind to `127.0.0.1`, keep samples below a documented duration/size cap, generate collision-resistant IDs, validate MIME/header content, and write synthesis output into a temporary directory removed after response. Load F5 lazily, retry once on CPU after CUDA OOM, and return a concise error.

- [ ] **Step 5: Add lazy F5 service start**

Expose an Electron call that starts/install-checks F5 only from the voice-clone UI, and make launcher shutdown terminate it when it was started by the app.

- [ ] **Step 6: Run F5 tests to verify they pass**

Run: `node --test tests/f5-service.test.mjs`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add scripts/f5-tts-bootstrap.py scripts/f5-tts-service.py scripts/local-service.mjs scripts/dev.mjs tests/f5-service.test.mjs
git commit -m "feat: add opt-in F5 voice service"
```

### Task 5: Voice settings, consent, and F5 playback

**Files:**
- Create: `src/renderer/src/lib/components/VoiceStudio.svelte`
- Modify: `src/renderer/src/lib/components/Main.svelte`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/preload/content-preload.ts`
- Modify: `tests/voice-studio.test.mjs`

**Interfaces:**
- Consumes all Task 4 endpoints and state types.
- Produces a `Голос` UI with `Piper` and `Мой голос` choices.
- Produces `window.electronAPI.f5Status`, `f5Install`, `f5UploadVoice`, `f5DeleteVoice`, and `f5Speak` methods.

- [ ] **Step 1: Write failing voice-studio tests**

Assert that Piper is selected by default, a consent notice appears before upload, a reference sample can be uploaded/listed/deleted, F5 cannot speak without a selected sample, and raw service errors are not shown in chat.

- [ ] **Step 2: Run voice-studio tests to verify they fail**

Run: `node --test tests/voice-studio.test.mjs`

Expected: FAIL because the voice studio and bridge calls are absent.

- [ ] **Step 3: Implement `VoiceStudio.svelte` and IPC bridge**

Place the consent copy next to upload, show F5 installation/progress/device state, keep stored samples local, and provide deletion. Keep the existing Piper read-aloud path as default and use F5 only after the user selects `Мой голос` and a saved sample.

- [ ] **Step 4: Integrate F5 playback into the existing audio controller**

Reuse `stopLocalSpeechPlayback()` and browser `Audio` object URL handling from `content-preload.ts`. A failed F5 request must preserve the chat reply and offer Piper retry rather than displaying a technical trace.

- [ ] **Step 5: Run voice-studio tests to verify they pass**

Run: `node --test tests/voice-studio.test.mjs`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/lib/components/VoiceStudio.svelte src/renderer/src/lib/components/Main.svelte src/main/index.ts src/preload/index.ts src/preload/content-preload.ts tests/voice-studio.test.mjs
git commit -m "feat: add F5 voice studio"
```

### Task 6: Full verification and desktop launch check

**Files:**
- Modify: `README.md`
- Modify: `tests/voice.test.mjs`
- Modify: `tests/local-services.test.mjs`

**Interfaces:**
- Consumes Tasks 1–5.
- Produces user documentation for GPU/CPU fallbacks, local data location, consent, and model-install expectation.

- [ ] **Step 1: Add end-to-end launcher verification test**

Test that `npm run dev` registers YOLO health before opening the desktop UI, leaves F5 idle until requested, and preserves Piper’s existing `/speak` service.

- [ ] **Step 2: Run complete automated suite**

Run: `node --test tests/*.test.mjs && npm run typecheck && npx electron-vite build`

Expected: all tests pass, type checking exits 0, and Electron/Vite build exits 0.

- [ ] **Step 3: Perform local runtime smoke tests**

Launch with the desktop shortcut. Confirm YOLO health and one detection request, then open `Голос`, confirm Piper works without F5 installed, and verify the F5 install control exposes device/status rather than blocking the chat.

- [ ] **Step 4: Update README**

Document the new local functions, RTX 3050 expectation, one-time download behaviour, local-only guarantee, and limitations of F5 on 4 GB VRAM.

- [ ] **Step 5: Commit**

```bash
git add README.md tests/voice.test.mjs tests/local-services.test.mjs
git commit -m "docs: document local vision and voice features"
```

## Self-review

- The plan maps every design requirement to Tasks 1–6: local-only execution, compact YOLO, GPU/CPU fallback, lazy F5, Piper preservation, consent/sample deletion, and testable launch behaviour.
- The two selected features are separated by stable HTTP contracts; neither task depends on undocumented internals of the other.
- The five highest-risk user-facing cases are each pinned to a task test in Review Focus.
- Video generation, lip-sync, Flux, and Fish Speech remain explicitly out of scope as required by the design.
