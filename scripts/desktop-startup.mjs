import { createHash } from 'node:crypto'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

export function desktopPipe(root) {
  const key = createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 20)
  return process.platform === 'win32' ? `\\\\.\\pipe\\romawebui-${key}` : path.join(os.tmpdir(), `romawebui-${key}.sock`)
}

export function listenForDesktopActivation(pipe, showWindow) {
  const server = net.createServer((socket) => {
    socket.setTimeout(1500, () => socket.destroy())
    socket.on('error', () => {})
    socket.once('data', (message) => {
      if (message.toString() === 'show\n') {
        showWindow()
        socket.end('opened\n')
      } else socket.destroy()
    })
  })
  server.on('error', () => {})
  server.listen(pipe)
  return server
}

export function activateDesktop(pipe) {
  return new Promise((resolve) => {
    const socket = net.connect(pipe)
    const finish = (opened) => { socket.destroy(); resolve(opened) }
    socket.setTimeout(1500, () => finish(false))
    socket.once('connect', () => socket.write('show\n'))
    socket.once('data', (message) => finish(message.toString() === 'opened\n'))
    socket.once('error', () => finish(false))
    socket.once('end', () => finish(false))
  })
}

/** Open the desktop before waiting for any local model or companion service. */
export function startDesktop({ openWindow, prepareBackend, prepareSpeech, prepareKnowledge, onError, signal }) {
  const child = openWindow()
  const run = async (name, task) => {
    if (signal.aborted) return
    try {
      await task()
    } catch (error) {
      if (!signal.aborted) onError(name, error)
    }
  }
  const background = Promise.all([
    Promise.resolve().then(() => run('speech', prepareSpeech)),
    Promise.resolve().then(() => run('backend', async () => {
      await prepareBackend()
      if (!signal.aborted) await prepareKnowledge()
    }))
  ])
  return { child, background }
}
