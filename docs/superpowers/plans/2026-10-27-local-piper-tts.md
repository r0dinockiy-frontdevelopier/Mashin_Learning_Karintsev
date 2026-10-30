# Local Piper TTS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace unreliable Windows speech synthesis with local offline Russian Piper TTS.

**Architecture:** A Python helper owns Piper provisioning and WAV synthesis. Electron calls it from the existing speech IPC handler and returns the generated file URL to the embedded chat, which plays it through a single `Audio` element.

**Tech Stack:** Electron, Node child processes, Python 3.12, `piper-tts`, WAV audio.

**Spec:** `docs/superpowers/specs/2026-10-27-local-piper-tts-design.md`

## Global Constraints

- Keep all text and audio local after the one-time Piper/model download.
- Use the existing `speech:speak` and `speech:stop` IPC requests.
- Never render raw subprocess commands or user text in an error.

## Review Focus

- Piper missing on first run provisions once before synthesis.
- A second reply stops the first audio before playback begins.
- A missing WAV produces a short localized error.
- `speech:stop` stops browser playback and the active synthesizer.

---

### Task 1: Local Piper synthesis helper

**Files:**
- Create: `scripts/piper-tts.py`
- Test: `tests/voice.test.mjs`

- [ ] Write a failing source-contract test for the local Piper helper and its Russian voice model.
- [ ] Implement `scripts/piper-tts.py` to provision Piper and synthesize a WAV output path.
- [ ] Run the helper against a short Russian sentence and confirm a WAV is created.

### Task 2: Desktop speech transport

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/preload/content-preload.ts`
- Test: `tests/voice.test.mjs`

- [ ] Write failing tests that require `speech:speak` to invoke Piper and return an audio URL.
- [ ] Replace the PowerShell/SAPI handler with the Piper helper and cancel prior synthesis safely.
- [ ] Play the returned local WAV in the embedded chat and stop it through `speech:stop`.
- [ ] Run type checks, the full test suite, and a production build.
