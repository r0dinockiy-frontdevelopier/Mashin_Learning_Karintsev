# RomaWebUI Knowledge Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver one local Qwen chat backed by a tested Russian pgvector knowledge base.

**Architecture:** The Electron launcher supplies deterministic local Open WebUI RAG defaults. A provisioning script enables pgvector, creates or updates the curated knowledge collection through Open WebUI, and verifies retrieval. The guest-page stylesheet removes model selection while retaining the fixed Qwen chat.

**Tech Stack:** Electron, TypeScript, Node.js tests, Open WebUI, Ollama, PostgreSQL/pgvector.

**Spec:** `docs/superpowers/specs/2026-10-27-roma-rag-design.md`

## Global Constraints

- Use `qwen3.5:latest` for chat and `qwen3-embedding:4b` for embeddings.
- Use only loopback-local RomaWebUI startup for unauthenticated operation.
- Preserve existing chats until replacement knowledge is verified.
- Do not log secrets.

## Review Focus

- An embedding-model switch must trigger a full re-index instead of mixing incompatible vector dimensions.
- The fixed model must be both the default request target and absent from the user-facing picker.
- Failed source downloads or indexing must stop provisioning without replacing existing knowledge.
- Knowledge must be attached to the custom Qwen model, not merely uploaded.
- Retrieval tests must cover KNRTU, Kazan, Udmurtia and one no-answer case.

### Task 1: Local RAG Runtime Defaults

**Files:**
- Modify: `src/main/utils/index.ts`
- Modify: `scripts/backend.mjs`
- Test: `tests/local-install.test.mjs`

**Interfaces:**
- Produces: local Open WebUI environment variables for pgvector, Ollama embeddings and the default Qwen model.

- [ ] **Step 1: Write failing tests** for the three required local RAG environment values and the fixed default model.
- [ ] **Step 2: Run `node --test tests/local-install.test.mjs`** and verify the new assertions fail.
- [ ] **Step 3: Add local-only environment values** `VECTOR_DB=pgvector`, `RAG_EMBEDDING_ENGINE=ollama`, `RAG_EMBEDDING_MODEL=qwen3-embedding:4b`, and the Qwen default without changing exposed-server behavior.
- [ ] **Step 4: Run `node --test tests/local-install.test.mjs`** and verify it passes.

### Task 2: Fixed Model UI

**Files:**
- Modify: `src/preload/content-preload.ts`
- Test: `tests/branding.test.mjs`

**Interfaces:**
- Produces: an injected local-only CSS marker that hides model-selection controls while leaving the active model name visible.

- [ ] **Step 1: Write a failing test** that expects a local-only fixed-model selector rule.
- [ ] **Step 2: Run `node --test tests/branding.test.mjs`** and verify it fails.
- [ ] **Step 3: Add the narrow injected CSS rule** for the Open WebUI model picker.
- [ ] **Step 4: Run `node --test tests/branding.test.mjs`** and verify it passes.

### Task 3: Curated Knowledge Provisioning

**Files:**
- Create: `resources/knowledge/knrtu.md`
- Create: `resources/knowledge/kazan-landmarks.md`
- Create: `resources/knowledge/udmurtia.md`
- Create: `scripts/provision-rag.mjs`
- Create: `tests/provision-rag.test.mjs`

**Interfaces:**
- Produces: idempotent `node scripts/provision-rag.mjs` that validates Ollama models, enables pgvector, uploads and attaches the three source documents to the fixed custom model, and validates retrieval.

- [ ] **Step 1: Write failing tests** for required source files, fixed models, idempotence markers and topic probes.
- [ ] **Step 2: Run `node --test tests/provision-rag.test.mjs`** and verify it fails.
- [ ] **Step 3: Create cited Russian knowledge documents** using official sources.
- [ ] **Step 4: Implement provisioning with fail-fast validation and replacement only after successful indexing.**
- [ ] **Step 5: Run the provisioning test** and verify it passes.

### Task 4: End-to-End Verification

**Files:**
- Modify: `README.md`

**Interfaces:**
- Produces: reproducible local setup and verification steps.

- [ ] **Step 1: Document the fixed model, knowledge provisioning command and retrieval checks.**
- [ ] **Step 2: Run `node --test tests/*.test.mjs`, `npm run typecheck:node`, `npx electron-vite build`, and `git diff --check`.**
- [ ] **Step 3: Start the local backend and run the four retrieval probes against the active knowledge collection.**
