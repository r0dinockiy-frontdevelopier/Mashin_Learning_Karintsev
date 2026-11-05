import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const readOrEmpty = async (url) => readFile(url, 'utf8').catch(() => '')

test('RomaAI defines the five workspace navigation contract', async () => {
  const source = await readOrEmpty(new URL('../src/renderer/src/lib/roma/workspaces.ts', import.meta.url))

  assert.match(source, /'chat' \| 'voice' \| 'foto' \| 'video' \| 'settings'/)
  assert.match(source, /ROMA_NAV_ITEMS/)
})

test('RomaAI voice bridge sends bounded request and reply events', async () => {
  const source = await readOrEmpty(new URL('../src/renderer/src/lib/roma/voice-turn-bridge.ts', import.meta.url))

  assert.match(source, /requestVoiceTurn/)
  assert.match(source, /bindVoiceTurnWebview/)
  assert.match(source, /roma:voice-turn/)
  assert.match(source, /roma:voice-turn-result/)
  assert.match(source, /180_000/)
})

test('RomaAI shell keeps the local chat alive behind five workspace views', async () => {
  const [main, shell, workspaces, connections, content] = await Promise.all([
    readOrEmpty(new URL('../src/renderer/src/lib/components/Main.svelte', import.meta.url)),
    readOrEmpty(new URL('../src/renderer/src/lib/components/RomaShell.svelte', import.meta.url)),
    readOrEmpty(new URL('../src/renderer/src/lib/roma/workspaces.ts', import.meta.url)),
    readOrEmpty(new URL('../src/renderer/src/lib/components/Main/Connections.svelte', import.meta.url)),
    readOrEmpty(new URL('../src/renderer/src/lib/components/Main/Connections/Content.svelte', import.meta.url))
  ])

  assert.match(main, /activeWorkspace.*'chat'/s)
  assert.match(main, /RomaShell/)
  assert.match(main, /RomaVoiceWorkspace/)
  assert.match(main, /RomaFotoWorkspace/)
  assert.match(main, /RomaVideoWorkspace/)
  assert.match(main, /Settings/)
  assert.doesNotMatch(main, /openInBrowser/)
  assert.match(shell, /RomaAI/)
  assert.match(workspaces, /Chat/)
  assert.match(workspaces, /Voice/)
  assert.match(workspaces, /Foto/)
  assert.match(workspaces, /Video/)
  assert.match(shell, /Settings/)
  assert.match(connections, /isChatWorkspace/)
  assert.match(content, /isChatWorkspace/)
  assert.doesNotMatch(content, /openVision\?\./)
  assert.doesNotMatch(content, /openVoiceStudio\?\./)
})
