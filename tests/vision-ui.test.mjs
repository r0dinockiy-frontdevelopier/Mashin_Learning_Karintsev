import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('vision workspace has an explicit local-first detection flow', async () => {
  const source = await readFile(new URL('../src/renderer/src/Vision.svelte', import.meta.url), 'utf8')

  assert.match(source, /Зрение/)
  assert.match(source, /Перетащите изображение/)
  assert.match(source, /type="file"/)
  assert.match(source, /getUserMedia/)
  assert.match(source, /Камера/)
  assert.match(source, /FormData/)
  assert.match(source, /\/detect/)
  assert.match(source, /detections/)
  assert.match(source, /imageBase64/)
  assert.match(source, /Устройство:/)
})

test('RomaAI Foto workspace starts vision through narrow local preload APIs', async () => {
  const preload = await readFile(new URL('../src/preload/index.ts', import.meta.url), 'utf8')
  const main = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  const workspace = await readFile(
    new URL('../src/renderer/src/lib/components/RomaFotoWorkspace.svelte', import.meta.url),
    'utf8'
  )

  assert.match(preload, /getVisionStatus/)
  assert.match(preload, /installVision/)
  assert.match(main, /vision:status/)
  assert.match(main, /vision:install/)
  assert.match(workspace, /data-roma-foto-workspace/)
})

test('chat photo attachment stays local and returns an annotated RomaWebUI response', async () => {
  const preload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.match(preload, /attachChatVisionControl/)
  assert.match(preload, /input\.type !== 'file'/)
  assert.match(preload, /127\.0\.0\.1:8092\/detect/)
  assert.match(preload, /form\.append\('image', file\)/)
  assert.match(preload, /data:image\/png;base64,/)
  assert.match(preload, /group.*label|label.*group/s)
  assert.match(preload, /обнаружил.*объект/iu)
  assert.match(preload, /attachNativeChatImageIntercept/)
})

test('chat vision handles an empty detection list without duplicating its control', async () => {
  const preload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.match(preload, /YOLO не обнаружил объектов на изображении/)
  assert.match(preload, /nativeChatImageInterceptAttached/)
  assert.match(preload, /appendChatVisionImage\(\s*responseCard/s)
})

test('native chat image attachments bypass the text model and run local YOLO instead', async () => {
  const preload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.match(preload, /attachNativeChatImageIntercept/)
  assert.match(preload, /data-roma-chat-vision-input/)
  assert.match(preload, /event\.stopImmediatePropagation\(\)/)
  assert.match(preload, /input\.files\?\.item\(0\)/)
  assert.match(preload, /void analyseChatImage\(file, composer\)/)
})

test('native attachment interception does not depend on Open WebUI nesting its file input in the chat form', async () => {
  const preload = await readFile(new URL('../src/preload/content-preload.ts', import.meta.url), 'utf8')

  assert.doesNotMatch(preload, /input\.closest\('form'\) === composerForm/)
  assert.match(preload, /const composer = getChatComposer\(\)/)
})
