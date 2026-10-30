export const getContentModeClass = ({ browserFirst, connectionId, view }) => {
  return browserFirst && connectionId === 'local' && view === 'connected'
    ? 'browser-first-content'
    : 'desktop-content'
}

export const shouldApplyLocalBlueTheme = (connectionId) => connectionId === 'local'

export const getLocalBlueThemeCss = () => `
  :root {
    --owui-desktop-blue: #081a33;
    --owui-desktop-blue-sidebar: #0b2347;
    --owui-desktop-blue-surface: #102f5d;
    --owui-desktop-blue-input: #0c274d;
    --owui-desktop-blue-accent: #45a3ff;
    --owui-desktop-text: #f8fbff;
    --owui-desktop-muted: #b9cbe5;
    --owui-desktop-border: rgba(173, 211, 255, 0.18);
  }

  html,
  body,
  #app {
    background: var(--owui-desktop-blue) !important;
    color: var(--owui-desktop-text) !important;
  }

  main,
  [class*="bg-white"],
  [class*="bg-gray-50"],
  [class*="bg-gray-100"] {
    background-color: var(--owui-desktop-blue-surface) !important;
    color: var(--owui-desktop-text) !important;
  }

  nav,
  aside {
    background-color: var(--owui-desktop-blue-sidebar) !important;
    border-color: var(--owui-desktop-border) !important;
  }

  /* RomaAI owns navigation at the desktop level; retain only the chat body. */
  nav,
  aside {
    display: none !important;
  }

  [class*="text-gray"],
  [class*="text-black"],
  [class*="text-slate"] {
    color: var(--owui-desktop-muted) !important;
  }

  h1,
  h2,
  h3,
  h4,
  [class*="font-semibold"],
  [class*="font-bold"] {
    color: var(--owui-desktop-text) !important;
  }

  textarea,
  input:not([type="checkbox"]):not([type="radio"]),
  [contenteditable="true"] {
    background-color: var(--owui-desktop-blue-input) !important;
    border: 1px solid var(--owui-desktop-border) !important;
    border-radius: 16px !important;
    color: var(--owui-desktop-text) !important;
  }

  textarea::placeholder,
  input::placeholder {
    color: var(--owui-desktop-muted) !important;
    opacity: 0.78 !important;
  }

  button:not([class*="bg-red"]),
  [role="button"]:not([class*="bg-red"]) {
    color: var(--owui-desktop-text) !important;
  }

  button:hover,
  [role="button"]:hover {
    background-color: rgba(69, 163, 255, 0.14) !important;
  }

  [class*="bg-blue"],
  [class*="bg-primary"] {
    background-color: var(--owui-desktop-blue-accent) !important;
    color: var(--owui-desktop-text) !important;
  }

  [class*="border-gray"],
  [class*="border-slate"] {
    border-color: var(--owui-desktop-border) !important;
  }
`

export const getFixedQwenModelCss = () => `
  [data-roma-fixed-model-control] {
    cursor: default !important;
    pointer-events: none !important;
  }

  [data-roma-fixed-model-control] svg {
    display: none !important;
  }

  [data-roma-upstream-logo] {
    display: none !important;
  }
`
