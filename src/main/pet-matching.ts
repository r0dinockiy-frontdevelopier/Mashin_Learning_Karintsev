import { spawn } from 'node:child_process'

type WorkerOptions = { python: string; script: string; timeoutMs?: number }

// A one-shot worker avoids network ports, backend sessions and authentication.
export class PetMatchingClient {
  private options: WorkerOptions
  private active = 0

  constructor(options: WorkerOptions) {
    this.options = options
  }

  async run<T = any>(request: Record<string, unknown>): Promise<T> {
    if (this.active >= 2) throw new Error('Сопоставление уже выполняется. Дождитесь завершения.')
    const input = JSON.stringify(request)
    if (Buffer.byteLength(input) > 32 * 1024 * 1024) throw new Error('Каталоги слишком велики.')
    this.active++
    try {
      return await new Promise<T>((resolve, reject) => {
        const child = spawn(this.options.python, [this.options.script], {
          windowsHide: true,
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
          stdio: ['pipe', 'pipe', 'pipe']
        })
        const chunks: Buffer[] = []
        let bytes = 0
        let errors = ''
        let settled = false
        const finish = (error?: Error, result?: T) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          if (error) reject(error)
          else resolve(result as T)
        }
        const timer = setTimeout(() => {
          child.kill()
          finish(new Error('Сопоставление заняло слишком много времени. Уменьшите каталоги и повторите.'))
        }, this.options.timeoutMs ?? 60000)
        child.stdout.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > 32 * 1024 * 1024) {
            child.kill()
            finish(new Error('Результат слишком велик. Уменьшите каталоги.'))
          } else chunks.push(chunk)
        })
        child.stderr.on('data', (chunk: Buffer) => { errors = (errors + chunk.toString('utf8')).slice(-3000) })
        child.once('error', () => finish(new Error('Не удалось запустить Python для сопоставления товаров.')))
        child.stdin.on('error', () => { /* close handles early worker exit */ })
        child.once('close', () => {
          if (settled) return
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            if (!payload.ok) finish(new Error(String(payload.error || 'Не удалось сопоставить товары.')))
            else finish(undefined, payload.result)
          } catch {
            finish(new Error(errors.includes('ModuleNotFoundError')
              ? 'Нужно подготовить модуль сопоставления. Нажмите «Подготовить модуль».'
              : 'Модуль сопоставления не ответил. Повторите попытку.'))
          }
        })
        child.stdin.end(input, 'utf8')
      })
    } finally {
      this.active--
    }
  }
}
