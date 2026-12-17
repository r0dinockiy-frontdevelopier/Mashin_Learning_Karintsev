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

test('desktop and Docker package metadata stay separated', () => {
  const packageJson = JSON.parse(readFileSync(file('package.json'), 'utf8'))
  const dockerPackage = JSON.parse(readFileSync(file('docker/frontend-package.json'), 'utf8'))
  assert.equal(packageJson.name, 'open-webui')
  assert.equal(packageJson.devDependencies?.electron !== undefined, true)
  assert.equal(dockerPackage.name, 'romaai-products-web')
  assert.equal(dockerPackage.dependencies?.electron, undefined)
  assert.equal(dockerPackage.devDependencies?.vite !== undefined, true)
})
