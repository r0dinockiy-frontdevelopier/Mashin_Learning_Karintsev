import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

export const LOOPBACK_HOST = '127.0.0.1'

export const isLoopbackOnly = (host) => host === LOOPBACK_HOST

export const getServiceCommand = (command, script) => ({ command, args: [script] })

const healthUrl = (port, healthPath) => `http://${LOOPBACK_HOST}:${port}${healthPath}`

const healthy = async (port, healthPath) => {
  try {
    const response = await fetch(healthUrl(port, healthPath), { signal: AbortSignal.timeout(1_500) })
    return response.ok
  } catch {
    return false
  }
}

/**
 * Start a loopback-only companion process only if an already-running instance
 * is not healthy. Services receive their host and port explicitly so they can
 * never accidentally bind to a LAN address.
 */
export const ensureLocalService = async ({
  name,
  script,
  port,
  healthPath = '/health',
  cwd,
  env = {},
  command = process.execPath,
  args = [script]
}) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name}: недопустимый порт локального сервиса`)
  }
  if (await healthy(port, healthPath)) return { port, process: null, started: false }
  if (!existsSync(script)) throw new Error(`${name}: не найден файл сервиса ${script}`)

  const child = spawn(command, args, {
    cwd,
    env: {
      ...process.env,
      ...env,
      ROMAWEBUI_SERVICE_HOST: LOOPBACK_HOST,
      ROMAWEBUI_SERVICE_PORT: String(port)
    },
    stdio: 'inherit',
    windowsHide: true
  })

  const exited = new Promise((_, reject) => {
    child.once('error', (error) => reject(error))
    child.once('exit', (code) => reject(new Error(`${name}: сервис завершился с кодом ${code ?? 'неизвестно'}`)))
  })

  for (let attempt = 0; attempt < 80; attempt++) {
    if (await Promise.race([healthy(port, healthPath), exited])) {
      return { port, process: child, started: true }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  try { child.kill() } catch {}
  throw new Error(`${name}: сервис не ответил на ${healthPath}`)
}
