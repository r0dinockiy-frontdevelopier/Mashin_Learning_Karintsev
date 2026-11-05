import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('RomaAI exposes a Video workspace for one photo, text, and an MP4 result', async () => {
  const [workspaces, main, video] = await Promise.all([
    read('../src/renderer/src/lib/roma/workspaces.ts'),
    read('../src/renderer/src/lib/components/Main.svelte'),
    read('../src/renderer/src/lib/components/RomaVideoWorkspace.svelte')
  ])

  assert.match(workspaces, /'video'/)
  assert.match(workspaces, /label: 'Video'/)
  assert.match(main, /RomaVideoWorkspace/)
  assert.match(video, /data-roma-video-workspace/)
  assert.match(video, /generateLipSyncVideo/)
  assert.match(video, /Создать видео/)
  assert.match(video, /video\/mp4/)
  assert.match(video, /maxLength=\{300\}/)
  assert.match(video, /URL\.revokeObjectURL/)
})
