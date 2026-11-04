# Voice Sample Recording Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a person record, review, and locally save a personal F5-TTS voice sample from the Voice screen.

**Architecture:** Extend `RomaVoiceWorkspace.svelte` with a second, isolated `MediaRecorder` lifecycle for the saved voice sample. Reuse the existing local `uploadF5Voice` path after the user stops recording and confirms consent; keep file upload available as an alternative.

**Tech Stack:** Svelte 5, TypeScript, browser MediaRecorder/Web Audio APIs, existing Electron preload API, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-05-voice-sample-recording-design.md`

## Global Constraints

- The sample stays local and saving requires explicit consent.
- A recording must be 5–30 seconds long.
- The sample recorder must not alter the live Voice conversation recorder.
- Microphone tracks and object URLs must be released on stop, cancel, or component destroy.

## Review Focus

- Denied microphone permission: present a concise error and do not leave a recording state active.
- A recording shorter than five seconds: reject it without replacing an existing selected sample.
- A recording longer than thirty seconds: stop it and retain the recorded sample for review.
- Leaving Voice while recording: stop the microphone and free the temporary preview URL.
- Saving a recorded sample: reuse the existing local upload API and consent gate.

---

### Task 1: Local sample recorder and review UI

**Files:**
- Modify: `src/renderer/src/lib/components/RomaVoiceWorkspace.svelte`
- Test: `tests/roma-voice-workspace.test.mjs`

**Interfaces:**
- Consumes: browser `navigator.mediaDevices.getUserMedia`, `MediaRecorder`, existing `uploadF5Voice` API.
- Produces: `startSampleRecording(): Promise<void>`, `stopSampleRecording(): Promise<void>`, and a recorded `File` accepted by `uploadSample()`.

- [x] **Step 1: Write the failing test**

Add a test that requires the Voice workspace to contain separate sample-recorder state, explicit start/stop buttons, a 5–30 second duration guard, a preview audio element, and cleanup through `onDestroy`.

- [x] **Step 2: Run test to verify it fails**

Run: `node --test tests/roma-voice-workspace.test.mjs`

Expected: FAIL because the sample-recorder UI and lifecycle are absent.

- [x] **Step 3: Implement the sample recorder in `RomaVoiceWorkspace.svelte`**

Use a distinct `MediaStream` and `MediaRecorder`; after manual stop, convert the blob to a `File`, create a local preview URL, and retain it only if it is 5–30 seconds long. Keep the file-picker route and pass either source through the existing consent-gated upload method.

- [x] **Step 4: Run test to verify it passes**

Run: `node --test tests/roma-voice-workspace.test.mjs`

Expected: PASS.

- [x] **Step 5: Commit**

Run: `git add src/renderer/src/lib/components/RomaVoiceWorkspace.svelte tests/roma-voice-workspace.test.mjs docs/superpowers/specs/2026-11-05-voice-sample-recording-design.md docs/superpowers/plans/2026-11-05-voice-sample-recording.md; git commit -m "feat: record personal voice samples"`
