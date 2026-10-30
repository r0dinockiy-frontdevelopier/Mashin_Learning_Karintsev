import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const readOrEmpty = async (url) => readFile(url, 'utf8').catch(() => '')

test('RomaAI Foto workspace sends one local image to YOLO and renders the result', async () => {
  const [workspace, preload, main] = await Promise.all([
    readOrEmpty(new URL('../src/renderer/src/lib/components/RomaFotoWorkspace.svelte', import.meta.url)),
    readOrEmpty(new URL('../src/preload/index.ts', import.meta.url)),
    readOrEmpty(new URL('../src/main/index.ts', import.meta.url))
  ])

  assert.match(workspace, /Перетащите изображение/)
  assert.match(workspace, /arrayBuffer\(\)/)
  assert.match(workspace, /detectVision/)
  assert.match(workspace, /imageBase64/)
  assert.match(workspace, /groupedDetections/)
  assert.match(workspace, /×/)
  assert.match(workspace, /YOLO не обнаружил объектов/)
  assert.match(preload, /getVisionStatus/)
  assert.match(preload, /installVision/)
  assert.match(preload, /detectVision/)
  assert.match(main, /ipcMain\.handle\('vision:detect'/)
  assert.match(main, /startVisionService\(\)/)
})
