# Browser-first desktop interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start the local Open WebUI experience inside a full-window Electron webview and present it in a blue-and-white visual theme.

**Architecture:** The desktop renderer retains the existing local-server lifecycle and error paths, but normal successful operation hides desktop navigation chrome. The existing webview preload injects a single idempotent stylesheet into the local Open WebUI document, leaving the installed Python package unmodified.

**Tech Stack:** Electron 39, Svelte 5, TypeScript, Tailwind CSS, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-10-26-browser-first-desktop-design.md`

## Global Constraints

- The local Open WebUI webview must remain isolated in its existing `persist:connection-local` partition.
- Do not modify the installed `open-webui` Python package or database configuration.
- Keep connection/server failure and setup UI available when a local server cannot become reachable.
- Apply the blue-and-white override only to the local webview; remote URLs keep their own styling.

## Review Focus

- Local server unavailable: preserve the setup/error surface instead of rendering an empty full-screen webview. Covered by Task 1.
- Remote connection selected later: do not inject the local blue stylesheet. Covered by Task 2.
- Webview reload or navigation: install exactly one copy of the stylesheet. Covered by Task 2.
- Existing signed-in local session: preserve the `persist:connection-local` partition. Covered by Task 1.
- Open WebUI markup changes: use CSS custom properties plus broad semantic selectors rather than fragile generated class names. Covered by Task 2.

---

### Task 1: Browser-first desktop layout

**Files:**
- Modify: `src/renderer/src/lib/components/Main.svelte:10-141`
- Modify: `src/renderer/src/lib/components/Main/Connections.svelte:12-626`
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte:11-275`
- Test: `tests/browser-first-ui.test.mjs`

**Interfaces:**
- Consumes: existing `connect(id: string): void`, `view: 'welcome' | 'install' | 'connected'`, and the local connection id `'local'`.
- Produces: `browserFirst` boolean props passed from `Main` through `Connections` to `Content`.

- [x] **Step 1: Write the failing layout test**

```js
test('browser-first layout removes desktop chrome but retains a local webview', async () => {
  assert.match(mainSource, /<Connections browserFirst/)
  assert.match(connectionsSource, /\{#if !browserFirst\}.*<Sidebar/s)
  assert.match(connectionsSource, /\{#if !browserFirst\}.*<StatusBar/s)
  assert.match(contentSource, /class=.*browserFirst.*content-webview-container/s)
})
```

- [x] **Step 2: Run the new test to verify it fails**

Run: `node --test tests/browser-first-ui.test.mjs`

Expected: FAIL because the `browserFirst` interface and conditional chrome do not exist yet.

- [x] **Step 3: Add `browserFirst: boolean` props and render the local connected webview edge-to-edge**

Pass a literal `browserFirst={true}` from `Main.svelte`; conditionally omit the desktop top bar, `Sidebar`, and `StatusBar` in `Connections.svelte`. In `Content.svelte`, remove desktop border/radius styling in browser-first mode but keep loading, setup, and failure overlays.

- [x] **Step 4: Run the layout test to verify it passes**

Run: `node --test tests/browser-first-ui.test.mjs`

Expected: PASS.

- [x] **Step 5: Leave the layout change uncommitted in the existing dirty workspace**

No commit was created because this is an existing dirty workspace containing unrelated user changes.

### Task 2: Local blue-and-white webview theme

**Files:**
- Modify: `src/preload/content-preload.ts:1-52`
- Modify: `src/renderer/src/lib/components/Main/Connections/Content.svelte:119-247`
- Test: `tests/browser-first-ui.test.mjs`

**Interfaces:**
- Consumes: local connection id `'local'` from the existing webview `partition` attribute and guest `dom-ready` events.
- Produces: exported `applyLocalBlueTheme(): Promise<string>` from `content-preload.ts`; the host invokes it only for the local webview after `dom-ready`.

- [x] **Step 1: Extend the failing theme test**

```js
test('blue theme is applied only to the local webview and is idempotent', async () => {
  assert.match(preloadSource, /export const applyLocalBlueTheme/)
  assert.match(preloadSource, /--owui-desktop-blue/)
  assert.match(contentSource, /connId === 'local'/)
  assert.match(contentSource, /executeJavaScript\(.*applyLocalBlueTheme/s)
})
```

- [x] **Step 2: Run the theme test to verify it fails**

Run: `node --test tests/browser-first-ui.test.mjs`

Expected: FAIL because no injected local theme exists.

- [x] **Step 3: Implement `applyLocalBlueTheme(): Promise<string>` in the guest preload**

Use `webFrame.insertCSS` with a stylesheet that defines a dark blue palette, white/blue text, and blue controls. Cache the returned key in module scope so reload handlers do not accumulate stylesheets.

- [x] **Step 4: Invoke the guest helper after `dom-ready` only when `connId === 'local'`**

Use the existing webview event wiring in `Content.svelte`; invoke the preload-world function via `executeJavaScript` and ignore a rejected call while the guest page is navigating.

- [x] **Step 5: Run the theme test to verify it passes**

Run: `node --test tests/browser-first-ui.test.mjs`

Expected: PASS.

- [x] **Step 6: Leave the theme change uncommitted in the existing dirty workspace**

No commit was created because this is an existing dirty workspace containing unrelated user changes.

### Task 3: Full verification

**Files:**
- Verify: `tests/local-install.test.mjs`
- Verify: `tests/browser-first-ui.test.mjs`

**Interfaces:**
- Consumes: browser-first layout and local-theme behavior from Tasks 1 and 2.
- Produces: validated production build.

- [x] **Step 1: Run targeted regression tests**

Run: `node --test tests/local-install.test.mjs tests/browser-first-ui.test.mjs`

Expected: PASS with no failing tests.

- [x] **Step 2: Run the full typecheck and production build**

Run: `npm run build`

Expected: successful Electron main, preload, and renderer builds.

- [x] **Step 3: Verify repository diff formatting**

Run: `git diff --check`

Expected: no output and exit code 0.
