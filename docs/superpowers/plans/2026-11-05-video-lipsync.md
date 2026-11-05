# Local Video Lip-Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local Video workspace that creates a short lip-synced MP4 from one portrait photo and typed text.

**Architecture:** The Svelte workspace sends one image and text through narrow Electron preload APIs. The main process synthesizes speech with the existing local Piper/F5 path and calls a loopback-only Wav2Lip service; the service returns a temporary MP4 as Base64 for preview and download.

**Tech Stack:** Svelte 5, Electron IPC, Node HTTP/child processes, Python FastAPI, Wav2Lip, Piper/F5-TTS, FFmpeg, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-05-video-lipsync-design.md`

## Global Constraints

- Input is one portrait image and up to 300 characters of text.
- Processing is local and services listen only on `127.0.0.1`.
- Result is a short MP4 with lip movement only; no head/body/background generation.
- Wav2Lip is downloaded and installed lazily; CUDA failure falls back to CPU.
- Existing chat, Voice and Foto functions must remain independent.

## Review Focus

- Photo with no face or several faces: show the service error without crashing the Video workspace.
- Empty or over-limit text: disable generation or show a concise validation message.
- Model installation or download failure: retain the selected image/text and show a retryable error.
- CUDA out-of-memory: retry on CPU and clearly report that it is slower.
- Generated MP4: browser preview uses a proper `video/mp4` Blob and its temporary object URL is released on replacement/destroy.

---

### Task 1: Wav2Lip local service and Electron bridge

**Files:**
- Create: `scripts/wav2lip-bootstrap.py`
- Create: `scripts/wav2lip-service.py`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Test: `tests/wav2lip-service.test.mjs`

**Interfaces:**
- Produces: `POST /generate` accepting multipart `image` and `text`/`audio`, returning MP4 bytes; `video:getStatus()` and `video:generate(image, text)` preload APIs.

- [ ] Write failing tests for loopback-only health, lazy bootstrap, 300-character limit, Wav2Lip invocation, and CPU fallback.
- [ ] Run `node --test tests/wav2lip-service.test.mjs` and confirm it fails because Video does not exist.
- [ ] Implement the bootstrap, service, main IPC handlers and preload API.
- [ ] Run `node --test tests/wav2lip-service.test.mjs` and confirm it passes.

### Task 2: RomaAI Video workspace

**Files:**
- Create: `src/renderer/src/lib/components/RomaVideoWorkspace.svelte`
- Modify: `src/renderer/src/lib/roma/workspaces.ts`
- Modify: `src/renderer/src/lib/components/Main.svelte`
- Test: `tests/roma-video-workspace.test.mjs`

**Interfaces:**
- Consumes: `window.electronAPI.getVideoStatus()` and `window.electronAPI.generateLipSyncVideo(image, text)`.
- Produces: a Video navigation destination with photo picker, text field, generation status, MP4 preview and download link.

- [ ] Write failing tests for Video navigation and image + text + MP4 result UI.
- [ ] Run `node --test tests/roma-video-workspace.test.mjs` and confirm it fails because the workspace does not exist.
- [ ] Implement the workspace and add it to RomaShell/Main.
- [ ] Run `node --test tests/roma-video-workspace.test.mjs` and confirm it passes.

### Task 3: Verification and delivery

**Files:**
- Modify: `README.md`
- Test: `tests/*.test.mjs`

- [ ] Add concise local Video usage documentation and RTX 3050 expectation.
- [ ] Run `npm run build`, `node --test tests/*.test.mjs`, and `git diff --check`.
- [ ] Run the service health check and one generated sample when model setup completes.
- [ ] Commit: `feat: add local lip sync video workspace`.
