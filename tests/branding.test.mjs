import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'

test('the desktop shell presents RomaWebUI instead of Open WebUI', async () => {
  const [html, main, preload] = await Promise.all([
    readFile(new URL('../src/renderer/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')
  ])

  assert.match(html, /<title>RomaWebUI<\/title>/)
  assert.match(main, /app\.name = 'RomaWebUI'/)
  assert.match(preload, /document\.title = 'RomaWebUI'/)
})

test('RomaWebUI ships a dedicated logo asset instead of the default mark', async () => {
  await access(new URL('../resources/roma-webui-logo.png', import.meta.url))
})

test('startup diagnostics never print the full runtime configuration', async () => {
  const main = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')

  assert.doesNotMatch(main, /log\.info\('Config:', CONFIG\)/)
  assert.match(main, /log\.info\('Configuration loaded'\)/)
})

test('the embedded local chat locks its fixed Qwen model instead of offering a picker', async () => {
  const [preload, theme, content] = await Promise.all([
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/renderer/src/lib/browser-first.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url), 'utf8')
  ])

  assert.match(preload, /applyFixedQwenModelUi/)
  assert.match(preload, /data-roma-fixed-model-control/)
  assert.match(theme, /\[data-roma-fixed-model-control\]/)
  assert.match(content, /applyFixedQwenModelUi/)
})

test('the embedded local chat replaces upstream branding with RomaWebUI', async () => {
  const [preload, theme, content] = await Promise.all([
    readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/renderer/src/lib/browser-first.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url), 'utf8')
  ])

  assert.match(preload, /replaceUpstreamOpenWebUiBranding/)
  assert.match(preload, /data-roma-upstream-logo/)
  assert.match(preload, /RomaWebUI/)
  assert.match(theme, /\[data-roma-upstream-logo\]/)
  assert.match(content, /applyRomaBrandingUi/)
})
