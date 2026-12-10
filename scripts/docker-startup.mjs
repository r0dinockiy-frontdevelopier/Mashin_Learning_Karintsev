import { execFile } from 'node:child_process'
import net from 'node:net'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const runDocker = async (args) => (await execute('docker', args, {
  windowsHide: true, timeout: 20_000, maxBuffer: 1024 * 1024
})).stdout

const canConnect = (port) => new Promise((resolve) => {
  const socket = net.connect({ host: '127.0.0.1', port })
  const finish = (ready) => { socket.destroy(); resolve(ready) }
  socket.setTimeout(800)
  socket.once('connect', () => finish(true))
  socket.once('timeout', () => finish(false))
  socket.once('error', () => finish(false))
})

/** Resume existing containers only; never recreate a user's database or models. */
export async function ensureDockerServices({
  ports, run = runDocker, reachable = canConnect,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), log = console.log
}) {
  if (!ports.every((port) => Number.isInteger(port) && port > 0 && port <= 65535)) {
    throw new Error('Недопустимый порт локального сервиса')
  }
  const missing = []
  for (const port of new Set(ports)) if (!await reachable(port)) missing.push(port)
  if (!missing.length) return

  const engineReady = async () => {
    try { return Boolean((await run(['info', '--format', '{{.ServerVersion}}'])).trim()) }
    catch { return false }
  }
  if (!await engineReady()) {
    log('[i] Запускаю Docker Desktop для локальной базы и модели…')
    await run(['desktop', 'start', '--detach'])
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await engineReady()) { ready = true; break }
      await sleep(1500)
    }
    if (!ready) throw new Error('Docker Desktop не успел запуститься. Откройте его и повторите запуск приложения.')
  }

  const ids = (await run(['container', 'ls', '-aq'])).trim().split(/\s+/).filter((id) => /^[a-f0-9]{12,64}$/.test(id))
  const format = '{"id":{{json .Id}},"name":{{json .Name}},"running":{{json .State.Running}},"ports":{{json .HostConfig.PortBindings}}}'
  const inventory = ids.length
    ? (await run(['inspect', '--format', format, ...ids])).trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line))
    : []
  const selected = new Map()
  for (const port of missing) {
    const container = inventory.find((item) => Object.entries(item.ports || {}).some(([key, bindings]) =>
      key.endsWith('/tcp') && (bindings || []).some((binding) => Number(binding.HostPort) === port)))
    if (!container) throw new Error(`Не найден существующий Docker-контейнер для локального порта ${port}.`)
    if (!container.running) selected.set(container.id, container)
  }
  if (selected.size) {
    log(`[i] Запускаю контейнеры: ${[...selected.values()].map((item) => item.name.replace(/^\//, '')).join(', ')}`)
    await run(['start', ...selected.keys()])
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    if ((await Promise.all(missing.map((port) => reachable(port)))).every(Boolean)) return
    await sleep(1000)
  }
  throw new Error(`Локальные службы не ответили на портах ${missing.join(', ')}.`)
}
