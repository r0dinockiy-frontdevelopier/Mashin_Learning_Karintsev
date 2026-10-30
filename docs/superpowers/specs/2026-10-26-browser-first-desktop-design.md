# Browser-first desktop interface

## Intent

When `npm run dev` starts successfully, the Electron window should show the
same Open WebUI chat interface that is available at the local browser URL:
models, conversations, and settings come from Open WebUI itself rather than a
second desktop navigation UI.

## Goals

- Start or connect to the configured local Open WebUI server and display it in
  a full-window webview.
- Remove the desktop top bar and connection sidebar from the normal local flow.
- Apply a blue background and white text to the embedded local Open WebUI UI.
- Preserve the existing server lifecycle, connection isolation, and failure UI.

## Non-goals

- Forking or modifying the installed Open WebUI Python package.
- Changing model/provider configuration or the database setup.
- Restyling remote connections unless they are explicitly selected later.

## Approaches considered

1. **Browser-first webview with injected CSS — selected.** Keep the existing
   webview and desktop bridge, automatically open the local connection, hide
   the desktop chrome, and inject a small scoped stylesheet into the local
   webview. This keeps the actual Open WebUI features intact while making the
   Electron app visually match the browser UI.
2. Keep the desktop sidebar and recolor only that shell. This would retain a
   second UI layer and would not match the browser experience requested.
3. Patch the installed Open WebUI package. This would be overwritten by package
   updates and would make deployment fragile.

## Implementation outline

1. Make the local connection the initial view when it is available; retain the
   existing setup/error screen only if the server cannot start.
2. Render the active Open WebUI webview edge-to-edge in browser-first mode.
3. Extend the webview preload bridge to inject a named blue-and-white
   stylesheet after the guest document is ready. The stylesheet affects the
   local webview only and is idempotent across reloads.
4. Add automated regression tests for browser-first rendering and theme
   injection, then build and run the test suite.

## Trade-offs

The host can safely style the isolated webview through its preload bridge, but
Open WebUI markup may change on upgrades. The injected stylesheet will use
stable color variables and broad element selectors, minimizing that risk.
