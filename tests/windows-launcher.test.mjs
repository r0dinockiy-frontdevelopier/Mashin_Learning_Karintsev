import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

const runFile = promisify(execFile)

test('hidden Windows shortcut keeps stdout and stderr without treating a warning as a failed launch', {
  skip: process.platform !== 'win32', timeout: 30_000
}, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'Roma launcher test '))
  try {
    const scripts = path.join(root, 'scripts')
    await mkdir(scripts)
    await writeFile(path.join(scripts, 'launch-romawebui.ps1'),
      await readFile(new URL('../scripts/launch-romawebui.ps1', import.meta.url)))
    await writeFile(path.join(scripts, 'dev.mjs'), [
      "console.log('fixture application opened')",
      "console.error('fixture optional service warning')",
      "console.log(process.cwd())"
    ].join('\n'))
    await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(scripts, 'launch-romawebui.ps1')], { windowsHide: true })
    const logs = path.join(root, '.roma-local', 'launcher')
    const latest = JSON.parse((await readFile(path.join(logs, 'latest.json'), 'utf8')).replace(/^\uFEFF/, ''))
    const stdout = await readFile(latest.stdout, 'utf8')
    const stderr = await readFile(latest.stderr, 'utf8')
    assert.ok(stdout.includes('fixture application opened'))
    assert.ok(stdout.includes(root))
    assert.ok(stderr.includes('fixture optional service warning'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
