import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = new URL('..', import.meta.url)
const file = (relative) => join(root.pathname.replace(/^\//, ''), ...relative.split('/'))

test('standalone web app keeps the course workspace outside the Open WebUI tree', () => {
  const app = readFileSync(file('web/src/App.svelte'), 'utf8')
  const workspace = file('web/src/components/RomaProductsWorkspace.svelte')
  const results = file('web/src/lib/pet-results.ts')
  const types = file('web/src/lib/pet-matching.ts')
  const desktopWorkspace = file('src/renderer/src/lib/components/RomaProductsWorkspace.svelte')

  assert.equal(existsSync(workspace), true, 'workspace component must be local to web/')
  assert.equal(existsSync(results), true, 'result helper must be local to web/')
  assert.equal(existsSync(types), true, 'domain types must be local to web/')
  assert.equal(existsSync(desktopWorkspace), true, 'desktop laboratory workspace must remain available')
  assert.doesNotMatch(app, /\.\.\/src\/renderer/)
  assert.doesNotMatch(readFileSync(workspace, 'utf8'), /\.\.\/\.\.\/\.\.\/\.\.\/shared/)
  assert.doesNotMatch(readFileSync(results, 'utf8'), /\.\.\/\.\.\/\.\.\/\.\.\/shared/)
})

test('standalone web app exposes one RomaAI shell for all laboratory and course workspaces', () => {
  const app = readFileSync(file('web/src/App.svelte'), 'utf8')
  for (const label of ['Chat', 'Voice', 'Foto', 'Video', 'Зоотовары']) {
    assert.match(app, new RegExp(label), `unified web shell must expose ${label}`)
  }
  assert.match(app, /activeWorkspace/, 'workspace navigation must have a single active state')
  assert.match(app, /RomaProductsWorkspace/, 'course workspace must be mounted inside the same shell')
})

test('browser shell mounts working laboratory workspaces instead of a Docker-only placeholder', () => {
  const app = readFileSync(file('web/src/App.svelte'), 'utf8')
  assert.match(app, /WebVoiceWorkspace|from '\.\/components\/WebVoiceWorkspace/, 'browser Voice workspace must be mounted')
  assert.match(app, /WebFotoWorkspace|from '\.\/components\/WebFotoWorkspace/, 'browser Foto workspace must be mounted')
  assert.match(app, /WebVideoWorkspace|from '\.\/components\/WebVideoWorkspace/, 'browser Video workspace must be mounted')
  assert.doesNotMatch(app, /Полный локальный запуск мультимедийного сервиса выполняется desktop-оболочкой/, 'web tabs must not be placeholders')
})

test('browser shell mirrors the Electron RomaShell geometry and navigation', () => {
  const app = readFileSync(file('web/src/App.svelte'), 'utf8')

  assert.match(app, /grid-template-columns:\s*minmax\(230px, min\(27vw, 360px\)\)/)
  assert.match(app, /rounded-br|border-radius:\s*0 0 34px 0/)
  assert.match(app, /Settings/)
  assert.match(app, /overflow:\s*hidden/)
  assert.doesNotMatch(app, /aside\s*\{\s*width:\s*250px/)
})

test('browser media previews permit local object URLs under the web CSP', () => {
  const index = readFileSync(file('web/index.html'), 'utf8')

  assert.match(index, /img-src[^;]*\bblob:/)
  assert.match(index, /media-src[^;]*\bblob:/)
})

test('Docker one-command startup provisions the Ollama models in one container', () => {
  const compose = readFileSync(file('compose.yaml'), 'utf8')

  assert.match(compose, /ollama serve & server_pid=\$\$!;/)
  assert.match(compose, /ollama pull qwen2\.5:3b;/)
  assert.match(compose, /ollama pull qwen3-embedding:4b;/)
  assert.doesNotMatch(compose, /ollama-models:/)
  assert.match(compose, /condition: service_healthy/)
  assert.match(compose, /ROMAAI_CHAT_URL: \$\{ROMAAI_CHAT_URL:-http:\/\/openwebui:8080\}/)
  assert.match(compose, /ROMAAI_VISION_URL: \$\{ROMAAI_VISION_URL:-http:\/\/vision:8092\}/)
  assert.match(compose, /vision\.Dockerfile/)
})

test('desktop and Docker package metadata stay separated', () => {
  const packageJson = JSON.parse(readFileSync(file('package.json'), 'utf8'))
  const dockerPackage = JSON.parse(readFileSync(file('docker/frontend-package.json'), 'utf8'))
  assert.equal(packageJson.name, 'open-webui')
  assert.equal(packageJson.devDependencies?.electron !== undefined, true)
  assert.equal(dockerPackage.name, 'romaai-products-web')
  assert.equal(dockerPackage.dependencies?.electron, undefined)
  assert.equal(dockerPackage.devDependencies?.vite !== undefined, true)
})
