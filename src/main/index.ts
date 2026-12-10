// @ts-nocheck

// ─── Stability guard: ELECTRON_RUN_AS_NODE ──────────────────────────────────
// If this variable is present in the environment (some integrated terminals,
// sandboxes and CI runners set it), electron.exe degrades into a plain Node.js
// process. Everything that touches `app` then explodes with the extremely
// confusing error "Cannot read properties of undefined (reading 'isPackaged')"
// and the window never appears. We must remove it *before* any module that
// reads `app` is loaded, so this runs above every import.
// `delete` (rather than `= undefined`) truly removes the variable from the
// environment block inherited by child processes.
delete process.env.ELECTRON_RUN_AS_NODE

import {
  app,
  shell,
  session,
  clipboard,
  nativeImage,
  desktopCapturer,
  systemPreferences,
  BrowserWindow,
  globalShortcut,
  MessageChannelMain,
  Notification,
  Menu,
  ipcMain,
  Tray,
  dialog
} from 'electron'
import path, { join } from 'path'
import { readFile, statfs } from 'fs/promises'
import { execFile, spawn } from 'child_process'

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, writeFileSync, unlinkSync } from 'fs'
import { tmpdir } from 'node:os'

import {
  getLogFilePath,
  clearAllServerLogs,
  getConfig,
  getUserDataPath,
  getInstallDir,
  getServerLog,
  getServerPIDs,
  getServerProcess,
  installPackage,
  installPython,
  isPackageInstalled,
  isPythonInstalled,
  getPackageVersion,
  uninstallPackage,
  isUvInstalled,
  openUrl,
  resetApp,
  setConfig,
  startServer,
  stopAllServers,
  uninstallPython,
  waitForUrl,
  validateRemoteUrl,
  type AppConfig,
  type Connection
} from './utils'

import {
  startOpenTerminal,
  stopOpenTerminal,
  getOpenTerminalInfo,
  getOpenTerminalPty,
  getOpenTerminalLog,
  validateOpenTerminalProcess
} from './utils/open-terminal'

import {
  setupLlamaCpp,
  startLlamaCpp,
  stopLlamaCpp,
  getLlamaCppInfo,
  getLlamaCppLog,
  getLlamaCppPty,
  validateLlamaCppProcess,
  checkLlamaCppUpdate,
  updateLlamaCpp,
  uninstallLlamaCpp
} from './utils/llamacpp'

import {
  listModels,
  downloadModel,
  deleteModel,
  cancelDownload,
  getModelsDir,
  searchModels,
  getRepoFiles
} from './utils/huggingface'

import { initUpdater, checkForUpdates, downloadUpdate, installUpdate } from './updater'
import { localVoiceOrigin, requestLocalVoiceReply, signInForLocalVoice } from './roma-voice'
import { PetMatchingClient } from './pet-matching'
import { listenForDesktopActivation } from '../../scripts/desktop-startup.mjs'

import log from 'electron-log'
log.transports.file.resolvePathFn = () => getLogFilePath('main')

import icon from '../../resources/roma-webui-logo.png?asset'

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox')

  // Work around /dev/shm access failures in AppImage and other containerised
  // environments.  AppImage's FUSE mount can restrict child-process access to
  // /dev/shm even when --no-sandbox is set, causing FATAL crashes in the
  // Chromium zygote/renderer with "Unable to access(W_OK|X_OK) /dev/shm".
  // This flag tells Chromium to use /tmp for shared memory instead (#136).
  app.commandLine.appendSwitch('disable-dev-shm-usage')

  // Use the native Wayland backend when available instead of XWayland.
  // This is required for xdg-desktop-portal features like GlobalShortcuts
  // to work (the portal is enabled by default in Chromium 134+ / Electron 33+).
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto')

  // Force software GL rendering via SwiftShader.  The out-of-process GPU
  // crashes on Ubuntu 24.04+, certain Wayland compositors, and AppArmor-
  // restricted environments due to shared-memory allocation failures in
  // /dev/shm or /tmp (#119, #157).
  //
  // --disable-gpu kills the display compositor so <webview> guest surfaces
  // are never painted (#178).  --in-process-gpu breaks <webview> guest
  // compositing entirely (blank webviews on all Linux).
  //
  // SwiftShader keeps the GPU process out-of-process (required for
  // <webview> compositing) while using software rendering to avoid
  // driver-level crashes.
  app.commandLine.appendSwitch('use-gl', 'angle')
  app.commandLine.appendSwitch('use-angle', 'swiftshader')

  // Disable the GPU sandbox — the sandbox setup triggers shared-memory
  // allocation failures in /dev/shm.  The browser process is already
  // un-sandboxed (--no-sandbox above).
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}

// ─── GPU Crash Recovery ─────────────────────────────────
// When the GPU process crashes fatally (common on certain NVIDIA/Intel
// driver + Windows combos), we write a marker file and relaunch with
// --disable-gpu-sandbox so the user doesn't have to manually edit
// shortcut properties. On the next launch the marker is detected and
// the switch is applied preemptively.

const gpuCrashMarkerPath = join(app.getPath('userData'), '.gpu-sandbox-disabled')
const gpuSandboxDisabled = existsSync(gpuCrashMarkerPath)

if (gpuSandboxDisabled) {
  log.info('GPU sandbox disabled due to previous GPU process crash')
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}

// ─── GPU Crash Recovery, stage 2 (Windows) ──────────────
// On some Windows driver combinations --disable-gpu-sandbox is not enough and
// the GPU process keeps killing the whole app before any window shows up. When
// that happens twice we fall back to full software rendering for good so the
// app always starts. Must be called before the `ready` event.
//
// WEBUI_ENABLE_GPU controls this:
//   "1"  — always keep hardware acceleration (opt out of all fallbacks)
//   "0"  — force software rendering right now, no marker files involved
//   unset — automatic: software rendering only after repeated GPU failures
const gpuSoftMarkerPath = join(app.getPath('userData'), '.gpu-software-rendering')
const gpuSoftMode = existsSync(gpuSoftMarkerPath)
const gpuEnv = process.env.WEBUI_ENABLE_GPU
const forceSoftwareRendering = gpuEnv === '0' || (gpuSoftMode && gpuEnv !== '1')

if (forceSoftwareRendering) {
  log.info(
    gpuEnv === '0'
      ? 'Hardware acceleration disabled via WEBUI_ENABLE_GPU=0'
      : 'Hardware acceleration disabled (repeated GPU failures, software fallback)'
  )
  app.disableHardwareAcceleration()
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-gpu-compositing')
  app.commandLine.appendSwitch('disable-software-rasterizer')
}

// ─── Replaces @electron-toolkit/utils ───────────────────
// We deliberately do NOT import '@electron-toolkit/utils': it evaluates
// `electron.app.isPackaged` at module scope, which throws when Electron runs
// in Node mode. These are faithful re-implementations of the two helpers we
// actually used, so the dependency is no longer on the startup path.
const isDev = !app.isPackaged

/**
 * Equivalent of optimizer.watchWindowShortcuts() from @electron-toolkit/utils.
 * In development F12 toggles DevTools; in production Ctrl/Cmd+R and
 * Ctrl+Shift+I are blocked. Ctrl/Cmd +/- zoom is always blocked.
 */
const watchWindowShortcuts = (
  window: Electron.BrowserWindow,
  options: { escToCloseWindow?: boolean; zoom?: boolean } = {}
): void => {
  if (!window) return
  const { escToCloseWindow = false, zoom = false } = options
  const { webContents } = window

  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    if (!isDev) {
      if (input.code === 'KeyR' && (input.control || input.meta)) event.preventDefault()
      if (input.code === 'KeyI' && ((input.alt && input.meta) || (input.control && input.shift)))
        event.preventDefault()
    } else if (input.code === 'F12') {
      if (webContents.isDevToolsOpened()) webContents.closeDevTools()
      else webContents.openDevTools({ mode: 'undocked' })
    }

    if (escToCloseWindow && input.code === 'Escape' && input.key !== 'Process') {
      window.close()
      event.preventDefault()
    }

    if (!zoom) {
      if (input.code === 'Minus' && (input.control || input.meta)) event.preventDefault()
      if (input.code === 'Equal' && input.shift && (input.control || input.meta))
        event.preventDefault()
    }
  })
}

/**
 * Equivalent of electronApp.setAppUserModelId(). In development the executable
 * path is used so Windows groups taskbar entries and notifications correctly.
 */
const setAppUserModelId = (id: string): void => {
  if (process.platform === 'win32') {
    app.setAppUserModelId(isDev ? process.execPath : id)
  }
}

// Prevent Chromium from permanently blocking WebGL / 3-D APIs after
// repeated GPU process crashes within the same session.
app.disableDomainBlockingFor3DAPIs()

// ─── State ──────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let contentWindow: BrowserWindow | null = null
let spotlightWindow: BrowserWindow | null = null
let voiceInputWindow: BrowserWindow | null = null
let visionWindow: BrowserWindow | null = null
let voiceStudioWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuiting = false

let CONFIG: AppConfig | null = null
let SERVER_URL: string | null = null
let SERVER_STATUS: string | null = null
let SERVER_REACHABLE = false
let SERVER_PID: number | null = null
let AUTH_TOKEN: string | null = null
let voiceInputRecording = false
let speechProcess: ReturnType<typeof execFile> | null = null
let visionProcess: ReturnType<typeof spawn> | null = null
let visionInstallation: Promise<{ ready: boolean; installNeeded?: boolean; error?: string }> | null = null
let f5Process: ReturnType<typeof spawn> | null = null
type F5Status = { ready: boolean; available?: boolean; installed?: boolean; device?: string; error?: string }
let f5Installation: Promise<F5Status> | null = null
let videoProcess: ReturnType<typeof spawn> | null = null
let videoInstallation: Promise<{ ready: boolean; installNeeded?: boolean; error?: string }> | null = null

const VISION_PORT = 8092
const VISION_URL = `http://127.0.0.1:${VISION_PORT}`

const getVisionPythonPath = () =>
  join(process.env.APPDATA ?? app.getPath('appData'), 'open-webui', 'vision-python', 'Scripts', 'python.exe')

const getCompanionScriptPath = (name: string) =>
  app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'scripts', name)
    : join(app.getAppPath(), 'scripts', name)
const getVisionScriptPath = () => getCompanionScriptPath('yolo-service.py')
const getVisionBootstrapPath = () => getCompanionScriptPath('yolo-bootstrap.py')

const isVisionReady = async (): Promise<boolean> => {
  try {
    const response = await fetch(`${VISION_URL}/health`, { signal: AbortSignal.timeout(1_500) })
    return response.ok
  } catch {
    return false
  }
}

const waitForVision = async (): Promise<boolean> => {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await isVisionReady()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const startVisionService = async (): Promise<{ ready: boolean; installNeeded?: boolean; error?: string }> => {
  if (await isVisionReady()) return { ready: true }

  const python = getVisionPythonPath()
  const script = getVisionScriptPath()
  if (!existsSync(python)) return { ready: false, installNeeded: true }
  if (!existsSync(script)) return { ready: false, error: 'Не найден локальный файл сервиса YOLO.' }

  if (!visionProcess || visionProcess.killed) {
    visionProcess = spawn(python, [script], {
      cwd: app.getAppPath(),
      env: {
        ...process.env,
        ROMAWEBUI_SERVICE_HOST: '127.0.0.1',
        ROMAWEBUI_SERVICE_PORT: String(VISION_PORT)
      },
      stdio: 'ignore',
      windowsHide: true
    })
    visionProcess.once('exit', () => {
      visionProcess = null
    })
  }

  return (await waitForVision())
    ? { ready: true }
    : { ready: false, error: 'Локальный сервис YOLO не запустился. Откройте приложение заново после установки.' }
}

const installVisionService = async (): Promise<{ ready: boolean; installNeeded?: boolean; error?: string }> => {
  if (visionInstallation) return visionInstallation

  visionInstallation = (async () => {
    const appPython = join(getInstallDir(), 'python', 'python.exe')
    const bootstrap = getVisionBootstrapPath()
    if (!existsSync(appPython) || !existsSync(bootstrap)) {
      return { ready: false, error: 'Не найдено окружение RomaWebUI для установки YOLO.' }
    }

    try {
      await new Promise<void>((resolve, reject) => {
        execFile(appPython, [bootstrap], { cwd: app.getAppPath(), windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, _stdout, stderr) => {
          if (error) reject(new Error(String(stderr || error.message)))
          else resolve()
        })
      })
      return await startVisionService()
    } catch (error) {
      log.error('vision:install failed', error)
      return { ready: false, error: 'Не удалось установить YOLO. Проверьте подключение и свободное место на диске.' }
    } finally {
      visionInstallation = null
    }
  })()

  return visionInstallation
}

const F5_PORT = 8093
const F5_URL = `http://127.0.0.1:${F5_PORT}`
const getF5PythonPath = () =>
  join(process.env.APPDATA ?? app.getPath('appData'), 'open-webui', 'f5-python', 'Scripts', 'python.exe')
const getF5ScriptPath = () => getCompanionScriptPath('f5-tts-service.py')
const getF5BootstrapPath = () => getCompanionScriptPath('f5-tts-bootstrap.py')

const writableDirectory = (directory: string): boolean => {
  try {
    mkdirSync(directory, { recursive: true })
    const probe = mkdtempSync(join(directory, '.roma-write-'))
    rmdirSync(probe)
    return true
  } catch {
    return false
  }
}

const companionFallbackRoot = () =>
  app.isPackaged
    ? join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'RomaWebUI')
    : join(app.getAppPath(), '.roma-local')

const companionTempEnv = (name: string) => {
  let temp = tmpdir()
  if (!writableDirectory(temp)) {
    temp = join(companionFallbackRoot(), name)
    if (!writableDirectory(temp)) throw new Error('No writable temporary directory')
  }
  return { TMP: temp, TEMP: temp, TMPDIR: temp }
}

const f5StorageEnv = () => {
  const original = join(process.env.APPDATA ?? app.getPath('appData'), 'open-webui', 'f5-voices')
  const fallbackVoices = join(companionFallbackRoot(), 'f5-voices')
  const marker = join(fallbackVoices, '.initialized')
  let voiceDir = original
  if (existsSync(marker) || !writableDirectory(original)) {
    voiceDir = fallbackVoices
    if (!writableDirectory(voiceDir)) throw new Error('No writable F5 voice directory')
    if (!existsSync(marker)) {
      if (existsSync(original)) {
        for (const file of readdirSync(original)) {
          if (!/^(?:voices\.json|settings\.json|[a-f0-9]{32}\.(?:wav|mp3|flac|ogg))$/.test(file)) continue
          const destination = join(voiceDir, file)
          if (!existsSync(destination)) copyFileSync(join(original, file), destination)
        }
      }
      writeFileSync(marker, '')
    }
  }

  return { ROMAWEBUI_F5_VOICE_DIR: voiceDir, ...companionTempEnv('f5-temp') }
}

const f5Health = async (): Promise<any | null> => {
  try {
    const response = await fetch(`${F5_URL}/health`, { signal: AbortSignal.timeout(1_500) })
    if (!response.ok) return null
    const payload = await response.json()
    return payload?.serviceReady && payload?.f5Installed ? payload : null
  } catch {
    return null
  }
}

const startF5Service = async (): Promise<F5Status> => {
  const alreadyReady = await f5Health()
  if (alreadyReady) return { ready: alreadyReady.ready === true, available: true, installed: true, device: alreadyReady.device }
  const python = getF5PythonPath()
  const script = getF5ScriptPath()
  if (!existsSync(python)) return { ready: false, installed: false }
  if (!existsSync(script)) return { ready: false, installed: false, error: 'Не найден локальный файл F5-TTS.' }

  if (!f5Process || f5Process.killed) {
    let storage
    try {
      storage = f5StorageEnv()
    } catch (error) {
      log.error('f5:storage unavailable', error)
      return { ready: false, installed: true, error: 'Нет доступной папки для сохранения личного голоса.' }
    }
    f5Process = spawn(python, [script], {
      cwd: app.getAppPath(),
      env: { ...process.env, ...storage, ROMAWEBUI_SERVICE_HOST: '127.0.0.1', ROMAWEBUI_SERVICE_PORT: String(F5_PORT) },
      stdio: 'ignore',
      windowsHide: true
    })
    f5Process.once('exit', () => {
      f5Process = null
    })
  }

  for (let attempt = 0; attempt < 80; attempt++) {
    const status = await f5Health()
    if (status) return { ready: status.ready === true, available: true, installed: true, device: status.device }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return { ready: false, installed: true, error: 'Локальный сервис F5-TTS не запустился.' }
}

const installF5Service = async (): Promise<F5Status> => {
  if (f5Installation) return f5Installation
  f5Installation = (async () => {
    const appPython = join(getInstallDir(), 'python', 'python.exe')
    const bootstrap = getF5BootstrapPath()
    if (!existsSync(appPython) || !existsSync(bootstrap)) {
      return { ready: false, installed: false, error: 'Не найдено окружение RomaWebUI для установки F5-TTS.' }
    }
    try {
      let state = await startF5Service()
      if (!state.available) {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(appPython, [bootstrap], { cwd: app.getAppPath(), stdio: 'ignore', windowsHide: true })
          child.once('error', reject)
          child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`F5 bootstrap exited with ${code}`)))
        })
        state = await startF5Service()
      }
      if (!state.available || state.ready) return state
      const response = await fetch(`${F5_URL}/prepare`, {
        method: 'POST',
        signal: AbortSignal.timeout(600_000)
      })
      const result = await response.json()
      return response.ok && result.ready === true
        ? { ...state, ready: true, device: result.device }
        : { ...state, error: typeof result.detail === 'string' ? result.detail : 'Не удалось подготовить модель F5-TTS.' }
    } catch (error) {
      log.error('f5:install failed', error)
      return { ready: false, error: 'Не удалось подготовить F5-TTS. Для озвучки доступен Piper.' }
    } finally {
      f5Installation = null
    }
  })()
  return f5Installation
}

const VIDEO_PORT = Number(process.env.ROMAWEBUI_VIDEO_PORT || 8094)
const VIDEO_URL = `http://127.0.0.1:${VIDEO_PORT}`
const getVideoPythonPath = () =>
  join(process.env.APPDATA ?? app.getPath('appData'), 'open-webui', 'wav2lip-python', 'Scripts', 'python.exe')
const getVideoScriptPath = () => getCompanionScriptPath('wav2lip-service.py')
const getVideoBootstrapPath = () => getCompanionScriptPath('wav2lip-bootstrap.py')

const videoHealth = async (): Promise<any | null> => {
  try {
    const response = await fetch(`${VIDEO_URL}/health`, { signal: AbortSignal.timeout(1_500) })
    if (!response.ok) return null
    const payload = await response.json()
    return payload?.ready ? payload : null
  } catch {
    return null
  }
}

const startVideoService = async (): Promise<{ ready: boolean; installNeeded?: boolean; device?: string; error?: string }> => {
  const available = await videoHealth()
  if (available) return { ready: true, device: available.device }
  const python = getVideoPythonPath()
  const script = getVideoScriptPath()
  if (!existsSync(python)) return { ready: false, installNeeded: true }
  if (!existsSync(script)) return { ready: false, error: 'Не найден локальный файл Video-сервиса.' }

  if (!videoProcess || videoProcess.killed) {
    let tempEnv
    try {
      tempEnv = companionTempEnv('video-temp')
    } catch {
      return { ready: false, error: 'Video не удалось найти доступную папку для временных файлов.' }
    }
    videoProcess = spawn(python, [script], {
      cwd: app.getAppPath(),
      env: { ...process.env, ...tempEnv, ROMAWEBUI_SERVICE_HOST: '127.0.0.1', ROMAWEBUI_SERVICE_PORT: String(VIDEO_PORT) },
      stdio: 'ignore',
      windowsHide: true
    })
    videoProcess.once('exit', () => {
      videoProcess = null
    })
    videoProcess.once('error', (error) => {
      log.error('video:start failed', error.code)
      videoProcess = null
    })
  }

  for (let attempt = 0; attempt < 120; attempt++) {
    const state = await videoHealth()
    if (state) return { ready: true, device: state.device }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return { ready: false, error: 'Локальный Video-сервис не запустился.' }
}

const renderPiperAudio = (text: string, trackPlayback = false): Promise<Buffer | null> => {
  const python = join(getInstallDir(), 'python', 'python.exe')
  const script = getCompanionScriptPath('piper-tts.py')
  const voices = join(getUserDataPath(), 'piper-voices')
  if (!existsSync(python) || !existsSync(script)) {
    throw new Error('Локальная озвучка Piper не установлена.')
  }
  if (trackPlayback && speechProcess && !speechProcess.killed) speechProcess.kill()

  return new Promise((resolve, reject) => {
    const child = execFile(python, [
      script,
      '--voices-dir', voices,
      '--output', '-',
      '--text-base64', Buffer.from(text, 'utf8').toString('base64')
    ], {
      encoding: 'buffer',
      windowsHide: true,
      timeout: 45_000,
      maxBuffer: 32 * 1024 * 1024
    }, (error, audio) => {
      const cancelled = trackPlayback && speechProcess !== child
      if (speechProcess === child) speechProcess = null
      if (cancelled) {
        resolve(null)
      } else if (error || audio.length < 44 || audio.subarray(0, 4).toString('ascii') !== 'RIFF') {
        log.error('speech:piper-failed', { code: error?.code ?? 'invalid-wav' })
        reject(new Error('Не удалось подготовить локальное аудио Piper.'))
      } else {
        resolve(audio)
      }
    })
    if (trackPlayback) speechProcess = child
  })
}

const installVideoService = async (): Promise<{ ready: boolean; installNeeded?: boolean; error?: string }> => {
  if (videoInstallation) return videoInstallation
  videoInstallation = (async () => {
    const appPython = join(getInstallDir(), 'python', 'python.exe')
    const bootstrap = getVideoBootstrapPath()
    if (!existsSync(appPython) || !existsSync(bootstrap)) {
      return { ready: false, error: 'Не найдено окружение RomaAI для установки Video.' }
    }
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(appPython, [bootstrap], { cwd: app.getAppPath(), stdio: 'ignore', windowsHide: true })
        child.once('error', reject)
        child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Video bootstrap exited with ${code}`)))
      })
      return await startVideoService()
    } catch (error) {
      log.error('video:install failed', error)
      return { ready: false, error: 'Не удалось подготовить Wav2Lip. Проверьте интернет и свободное место на диске.' }
    } finally {
      videoInstallation = null
    }
  })()
  return videoInstallation
}

// ─── Global Shortcuts ───────────────────────────────────

/**
 * Check whether the current environment supports Electron's globalShortcut
 * API.  Since Chromium 134+ (Electron 33+) the GlobalShortcutsPortal
 * feature is enabled by default, which lets `globalShortcut.register()`
 * work transparently on Wayland via `xdg-desktop-portal`.  Combined with
 * `--ozone-platform-hint=auto` (set above for Linux), shortcuts should
 * "just work" on most modern desktops.
 *
 * We only bail out when we can positively detect an environment where
 * neither X11 key-grabs nor the portal will succeed (e.g. an older
 * Flatpak base app that doesn't expose the portal D-Bus name).
 */
function isGlobalShortcutSupported(): boolean {
  if (process.platform !== 'linux') return true

  // On Wayland the portal handles registration.  On X11 the classic
  // key-grab path is used.  Both should work, so we optimistically
  // return true and let tryRegisterShortcut surface per-shortcut
  // failures via notifications.
  return true
}

/**
 * Try to register a single global shortcut.  Returns true on success.
 * On failure a user-facing notification is shown (unless `silent` is set).
 */
function tryRegisterShortcut(
  accel: string,
  label: string,
  callback: () => void,
  silent = false
): boolean {
  try {
    const ok = globalShortcut.register(accel, callback)
    if (ok) {
      log.info(`${label} shortcut "${accel}" registered`)
      return true
    }
    log.warn(`${label} shortcut "${accel}" could not be registered (returned false)`)
    if (!silent) {
      new Notification({
        title: label,
        body: `Could not register shortcut "${accel}". It may be in use by another application.`
      }).show()
    }
    return false
  } catch (error) {
    log.warn(`${label} shortcut "${accel}" registration threw:`, error)
    if (!silent) {
      new Notification({
        title: label,
        body: `Failed to register shortcut "${accel}". It may conflict with another application.`
      }).show()
    }
    return false
  }
}

const registerShortcuts = (globalAccel?: string, spotlightAccel?: string, voiceInputAccel?: string, callAccel?: string): void => {
  globalShortcut.unregisterAll()

  // On Wayland / Flatpak global shortcuts are unsupported — skip silently.
  if (!isGlobalShortcutSupported()) {
    log.info(
      'Global shortcut registration skipped — unsupported environment ' +
      `(XDG_SESSION_TYPE=${process.env['XDG_SESSION_TYPE'] ?? '(unset)'}, ` +
      `FLATPAK_ID=${process.env['FLATPAK_ID'] ?? '(unset)'})`
    )
    return
  }

  // Global shortcut – bring main window to foreground
  if (globalAccel) {
    tryRegisterShortcut(globalAccel, 'Open WebUI', () => {
      if (mainWindow) {
        mainWindow.show()
        mainWindow.focus()
      } else {
        createMainWindow()
      }
    })
  }

  // Spotlight shortcut – toggle the spotlight input bar
  if (spotlightAccel) {
    tryRegisterShortcut(spotlightAccel, 'Spotlight', () => {
      const text = CONFIG?.spotlightClipboardPaste !== false
        ? (clipboard.readText()?.trim() || '')
        : ''
      toggleSpotlight(text)
    })
  }

  // Voice input shortcut – toggle microphone recording
  if (voiceInputAccel && CONFIG?.voiceInputEnabled !== false) {
    tryRegisterShortcut(voiceInputAccel, 'Voice Input', () => {
      toggleVoiceInput()
    })
  } else {
    log.info(`Voice input shortcut skipped — accel="${voiceInputAccel}", enabled=${CONFIG?.voiceInputEnabled}`)
  }

  // Call shortcut – open the voice/video call overlay
  if (callAccel && CONFIG?.callEnabled !== false) {
    tryRegisterShortcut(callAccel, 'Call', () => {
      toggleCall()
    })
  } else {
    log.info(`Call shortcut skipped — accel="${callAccel}", enabled=${CONFIG?.callEnabled}`)
  }
}

// ─── Spotlight Window ───────────────────────────────────
// Bar position within the fullscreen window (persisted to config).
let spotlightBarOffset: { x: number; y: number } | null = null

function loadSpotlightPosition(): void {
  if (CONFIG?.spotlightPosition) {
    spotlightBarOffset = { ...CONFIG.spotlightPosition }
  }
}

function createSpotlightWindow(): BrowserWindow {
  const { screen } = require('electron')
  const cursorPoint = screen.getCursorScreenPoint()
  const activeDisplay = screen.getDisplayNearestPoint(cursorPoint)
  const { x: sx, y: sy, width: sw, height: sh } = activeDisplay.bounds

  spotlightWindow = new BrowserWindow({
    x: sx,
    y: sy,
    width: sw,
    height: sh,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    focusable: true,
    // Ensure the window appears on whichever Space/desktop the user is
    // currently on, rather than pulling them back to the primary Space.
    visibleOnAllWorkspaces: true,
    icon: path.join(__dirname, 'assets/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/spotlight-preload.js'),
      sandbox: false,
      webviewTag: false
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    spotlightWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/spotlight.html`)
  } else {
    spotlightWindow.loadFile(join(__dirname, '../renderer/spotlight.html'))
  }

  // Hide on blur — but only when the window was truly visible and settled.
  let blurArmed = false
  spotlightWindow.on('focus', () => {
    blurArmed = false
    setTimeout(() => {
      blurArmed = true
    }, 200)
  })
  spotlightWindow.on('blur', () => {
    if (blurArmed) {
      spotlightWindow?.hide()
    }
  })

  spotlightWindow.on('closed', () => {
    spotlightWindow = null
  })

  return spotlightWindow
}

function showAndFocusSpotlight(win: BrowserWindow, initialQuery?: string): void {
  // On macOS, avoid `app.focus({ steal: true })` — it activates the whole
  // application and causes the window manager to switch back to whichever
  // Space the app was originally launched on (#179).  Instead, ensure the
  // window is visible on all workspaces and focus it directly.
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
  }

  // Reposition fullscreen window to the active display
  const { screen } = require('electron')
  const cursorPoint = screen.getCursorScreenPoint()
  const activeDisplay = screen.getDisplayNearestPoint(cursorPoint)
  const { x: sx, y: sy, width: sw, height: sh } = activeDisplay.bounds
  win.setBounds({ x: sx, y: sy, width: sw, height: sh })

  // Hide main window so it doesn't appear behind the transparent overlay
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
    mainWindow.hide()
  }

  win.show()
  win.focus()
  win.webContents.focus()

  // Send initial data to the renderer (bar offset + optional query)
  win.webContents.send('spotlight:init', {
    barOffset: spotlightBarOffset,
    screenSize: { width: sw, height: sh },
    query: initialQuery || ''
  })
}

function toggleSpotlight(selectedText?: string): void {
  if (spotlightWindow && !spotlightWindow.isDestroyed()) {
    if (spotlightWindow.isVisible()) {
      spotlightWindow.hide()
    } else {
      showAndFocusSpotlight(spotlightWindow, selectedText)
    }
  } else {
    const win = createSpotlightWindow()
    win.once('ready-to-show', () => {
      showAndFocusSpotlight(win, selectedText)
    })
  }
}

// ─── Voice Input Window ─────────────────────────────────

function createVoiceInputWindow(): BrowserWindow {
  const { screen } = require('electron')
  const cursorPoint = screen.getCursorScreenPoint()
  const activeDisplay = screen.getDisplayNearestPoint(cursorPoint)
  const { x: sx, y: sy, width: sw } = activeDisplay.bounds

  const winW = 340
  const winH = 72

  voiceInputWindow = new BrowserWindow({
    x: sx + Math.round((sw - winW) / 2),
    y: sy + 120,
    width: winW,
    height: winH,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    focusable: true,
    icon: path.join(__dirname, 'assets/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/voice-input-preload.js'),
      sandbox: false,
      webviewTag: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  // Grant microphone permission for the voice input window
  voiceInputWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(permission === 'media')
    }
  )

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    voiceInputWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/voice-input.html`)
  } else {
    voiceInputWindow.loadFile(join(__dirname, '../renderer/voice-input.html'))
  }

  voiceInputWindow.on('closed', () => {
    voiceInputWindow = null
    voiceInputRecording = false
  })

  return voiceInputWindow
}

function createVisionWindow(): BrowserWindow {
  if (visionWindow && !visionWindow.isDestroyed()) {
    visionWindow.show()
    visionWindow.focus()
    return visionWindow
  }

  visionWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    title: 'RomaWebUI — Зрение',
    icon: path.join(__dirname, 'assets/icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#071c38',
    webPreferences: {
      preload: join(__dirname, '../preload/vision-preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    visionWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/vision.html`)
  } else {
    visionWindow.loadFile(join(__dirname, '../renderer/vision.html'))
  }

  visionWindow.on('closed', () => {
    visionWindow = null
  })
  return visionWindow
}

function createVoiceStudioWindow(): BrowserWindow {
  if (voiceStudioWindow && !voiceStudioWindow.isDestroyed()) {
    voiceStudioWindow.show()
    voiceStudioWindow.focus()
    return voiceStudioWindow
  }

  voiceStudioWindow = new BrowserWindow({
    width: 860,
    height: 700,
    minWidth: 680,
    minHeight: 540,
    title: 'RomaWebUI — Голос',
    icon: path.join(__dirname, 'assets/icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#071c38',
    webPreferences: {
      preload: join(__dirname, '../preload/voice-studio-preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    voiceStudioWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/voice-studio.html`)
  } else {
    voiceStudioWindow.loadFile(join(__dirname, '../renderer/voice-studio.html'))
  }

  voiceStudioWindow.on('closed', () => {
    voiceStudioWindow = null
  })
  return voiceStudioWindow
}

function playChime(ascending: boolean): Promise<void> {
  return new Promise((resolve) => {
    const { execFile } = require('child_process')
    const fs = require('fs')
    const file = ascending ? 'chime-start.wav' : 'chime-stop.wav'
    const soundPath = app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'sounds', file)
      : join(app.getAppPath(), 'resources', 'sounds', file)

    const exists = fs.existsSync(soundPath)
    log.info(`playChime: ${ascending ? 'start' : 'stop'}, path=${soundPath}, exists=${exists}`)

    if (!exists) { resolve(); return }

    if (process.platform === 'darwin') {
      execFile('afplay', [soundPath], (err, stdout, stderr) => {
        if (err) log.warn('afplay error:', err.message, stderr)
        resolve()
      })
    } else if (process.platform === 'win32') {
      execFile('powershell', ['-NoProfile', '-Command',
        `(New-Object Media.SoundPlayer '${soundPath}').PlaySync()`
      ], () => resolve())
    } else {
      execFile('paplay', [soundPath], (err) => {
        if (err) execFile('aplay', [soundPath], () => resolve())
        else resolve()
      })
    }
  })
}

async function toggleVoiceInput(): Promise<void> {
  if (voiceInputRecording) {
    // Stop recording — chime plays in done/close handler after mic is released
    voiceInputRecording = false
    if (voiceInputWindow && !voiceInputWindow.isDestroyed()) {
      voiceInputWindow.webContents.send('voiceInput:state', { recording: false })
    }
    return
  }

  // Pre-flight: check microphone permission on macOS
  if (process.platform === 'darwin') {
    const micStatus = systemPreferences.getMediaAccessStatus('microphone')
    if (micStatus !== 'granted') {
      const granted = await systemPreferences.askForMediaAccess('microphone')
      if (!granted) {
        log.warn('Voice input: microphone permission denied')
        new Notification({
          title: 'Voice Input',
          body: 'Microphone access denied. Enable it in System Settings → Privacy & Security → Microphone, then restart the app.'
        }).show()
        return
      }
    }
  }

  // Pre-flight: check a connection is configured
  try {
    const conn = await getDefaultConnection()
    if (!conn) {
      log.warn('Voice input: no connection configured')
      new Notification({
        title: 'Voice Input',
        body: 'No connection configured. Set up a connection in Settings before using voice input.'
      }).show()
      return
    }
  } catch (err: any) {
    log.warn('Voice input: config check failed:', err)
  }

  // Start recording — chime plays concurrently (separate audio output path from mic input)
  voiceInputRecording = true
  playChime(true)

  if (voiceInputWindow && !voiceInputWindow.isDestroyed()) {
    voiceInputWindow.show()
    voiceInputWindow.focus()
    voiceInputWindow.webContents.send('voiceInput:state', { recording: true })
  } else {
    const win = createVoiceInputWindow()
    win.once('ready-to-show', () => {
      win.show()
      win.focus()
      setTimeout(() => {
        win.webContents.send('voiceInput:state', { recording: true })
      }, 100)
    })
  }
}

// ─── Call Shortcut ──────────────────────────────────────

async function toggleCall(): Promise<void> {
  // Pre-flight: check a connection is configured
  try {
    const conn = await getDefaultConnection()
    if (!conn) {
      log.warn('Call: no connection configured')
      new Notification({
        title: 'Call',
        body: 'No connection configured. Set up a connection in Settings before using the call shortcut.'
      }).show()
      return
    }

    const url = resolveConnectionUrl(conn)
    sendToRenderer('call', { connectionId: conn.id, url })

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show()
      mainWindow.focus()
    }
  } catch (err: any) {
    log.warn('Call: config check failed:', err)
  }
}

// ─── Windows ────────────────────────────────────────────

const DEFAULT_WINDOW_WIDTH = 1280
const DEFAULT_WINDOW_HEIGHT = 800
const MIN_WINDOW_WIDTH = 480
const MIN_WINDOW_HEIGHT = 360
const BOUNDS_SAVE_DEBOUNCE_MS = 500
const MIN_VISIBLE_OVERLAP_PX = 100

/** Last known non-maximized bounds, used to preserve restore geometry. */
let lastNormalBounds: Electron.Rectangle | null = null

/** Debounced persistence of the current window geometry to config. */
let boundsDebounceTimer: ReturnType<typeof setTimeout> | null = null

function debounceSaveWindowBounds(win: BrowserWindow): void {
  if (boundsDebounceTimer) clearTimeout(boundsDebounceTimer)
  boundsDebounceTimer = setTimeout(() => {
    if (win.isDestroyed()) return
    const maximized = win.isMaximized()
    const bounds = maximized ? (lastNormalBounds ?? win.getNormalBounds()) : win.getBounds()
    setConfig({ windowBounds: bounds, windowMaximized: maximized }).catch((err) =>
      log.warn('Failed to save window bounds:', err)
    )
  }, BOUNDS_SAVE_DEBOUNCE_MS)
}

/**
 * Returns true when at least `MIN_VISIBLE_OVERLAP_PX` of the saved
 * rectangle would be visible on one of the connected displays.
 */
function isBoundsOnVisibleDisplay(bounds: { x: number; y: number }): boolean {
  const { screen } = require('electron')
  const targetPoint = { x: bounds.x + MIN_VISIBLE_OVERLAP_PX / 2, y: bounds.y + MIN_VISIBLE_OVERLAP_PX / 2 }
  const display = screen.getDisplayNearestPoint(targetPoint)
  const { x, y, width, height } = display.workArea
  return (
    bounds.x + MIN_VISIBLE_OVERLAP_PX > x &&
    bounds.x < x + width &&
    bounds.y + MIN_VISIBLE_OVERLAP_PX > y &&
    bounds.y < y + height
  )
}

function trackNormalBounds(win: BrowserWindow): void {
  if (!win.isDestroyed() && !win.isMaximized()) {
    lastNormalBounds = win.getBounds()
  }
}

function createMainWindow(show = true): void {
  const saved = CONFIG?.windowBounds
  const windowOpts: Electron.BrowserWindowConstructorOptions = {
    width: saved?.width ?? DEFAULT_WINDOW_WIDTH,
    height: saved?.height ?? DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    icon: path.join(__dirname, 'assets/icon.png'),
    show: false,
    titleBarStyle: process.platform === 'win32' ? 'default' : 'hidden',
    trafficLightPosition: { x: 10, y: 10 },
    autoHideMenuBar: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    ...(process.platform === 'win32' ? { frame: true } : {}),
    ...(process.platform === 'linux' ? { icon } : {}),
    ...(process.platform !== 'darwin' ? { titleBarOverlay: true } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      webviewTag: true
    }
  }

  // Restore position only when the saved location is still on a visible display
  // (e.g. an external monitor may have been disconnected since last session).
  if (saved?.x != null && saved?.y != null && isBoundsOnVisibleDisplay(saved)) {
    windowOpts.x = saved.x
    windowOpts.y = saved.y
  }

  mainWindow = new BrowserWindow(windowOpts)
  mainWindow.setIcon(icon)

  if (CONFIG?.windowMaximized) {
    mainWindow.maximize()
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools()
  }

  if (show) {
    mainWindow.on('ready-to-show', () => {
      mainWindow?.show()
    })
  }

  mainWindow.webContents.setWindowOpenHandler((details) => {
    openUrl(details.url)
    return { action: 'deny' }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // ── Persist window bounds on geometry changes ──
  const onBoundsChanged = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    trackNormalBounds(mainWindow)
    debounceSaveWindowBounds(mainWindow)
  }
  mainWindow.on('resize', onBoundsChanged)
  mainWindow.on('move', onBoundsChanged)
  mainWindow.on('maximize', onBoundsChanged)
  mainWindow.on('unmaximize', onBoundsChanged)

  mainWindow.on('close', (event) => {
    if (!isQuiting) {
      if (CONFIG?.runInBackground === false) {
        isQuiting = true
        app.quit()
      } else {
        event.preventDefault()
        mainWindow?.hide()
      }
    }
  })
}

function createContentWindow(url: string, connectionId: string): BrowserWindow {
  if (contentWindow && !contentWindow.isDestroyed()) {
    contentWindow.loadURL(url)
    contentWindow.show()
    return contentWindow
  }

  contentWindow = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    icon: path.join(__dirname, 'assets/icon.png'),
    show: false,
    titleBarStyle: process.platform === 'win32' ? 'default' : 'hidden',
    trafficLightPosition: { x: 16, y: 16 },
    autoHideMenuBar: true,
    ...(process.platform === 'win32' ? { frame: true } : {}),
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      partition: `persist:connection-${connectionId}`
    }
  })

  // Enable media capture
  session
    .fromPartition(`persist:connection-${connectionId}`)
    .setPermissionRequestHandler((_webContents, permission, callback) => {
      const allowedPermissions = ['media', 'mediaKeySystem', 'notifications', 'clipboard-sanitized-write']
      callback(allowedPermissions.includes(permission))
    })

  contentWindow.on('ready-to-show', () => {
    contentWindow?.show()
  })

  contentWindow.webContents.setWindowOpenHandler((details) => {
    openUrl(details.url)
    return { action: 'deny' }
  })

  contentWindow.loadURL(url)

  contentWindow.on('close', (event) => {
    if (!isQuiting) {
      if (CONFIG?.runInBackground === false) {
        isQuiting = true
        app.quit()
      } else {
        event.preventDefault()
        contentWindow?.hide()
      }
    }
  })

  contentWindow.on('closed', () => {
    contentWindow = null
  })

  return contentWindow
}

// ─── Tray ───────────────────────────────────────────────

const updateTray = () => {
  if (!tray || !CONFIG) return

  // Remote connections from config
  const remoteItems = (CONFIG.connections || []).map((conn) => ({
    label: `${conn.id === CONFIG.defaultConnectionId ? '★ ' : ''}${conn.name}`,
    sublabel: conn.url,
    click: async () => {
      const result = await connectTo(conn)
      if (result) sendToRenderer('connection:open', result)
    }
  }))

  // Virtual local connection (when package is installed)
  const localItem = isPackageInstalled('open-webui')
    ? [{
        label: `${CONFIG.defaultConnectionId === 'local' ? '★ ' : ''}RomaWebUI (Local)`,
        sublabel: SERVER_URL || `http://127.0.0.1:${CONFIG.localServer?.port ?? 8080}`,
        click: async () => {
          const result = await connectTo(buildLocalConnection())
          if (result) sendToRenderer('connection:open', result)
        }
      }]
    : []

  const allItems = [...localItem, ...remoteItems]

  const trayMenuTemplate = [
    {
      label: 'Show RomaWebUI',
      click: () => {
        mainWindow?.show()
        mainWindow?.focus()
      }
    },
    { type: 'separator' },
    ...(allItems.length > 0
      ? [
          { label: 'Connections', enabled: false },
          ...allItems,
          { type: 'separator' }
        ]
      : []),
    ...(SERVER_STATUS === 'started' && SERVER_URL
      ? [
          {
            label: `Local: ${SERVER_URL}`,
            click: () => {
              if (SERVER_URL) clipboard.writeText(SERVER_URL)
            }
          },
          { type: 'separator' }
        ]
      : []),
    {
      label: 'Quit RomaWebUI',
      accelerator: 'CommandOrControl+Q',
      click: async () => {
        await stopServerHandler()
        isQuiting = true
        app.quit()
      }
    }
  ]

  const trayMenu = Menu.buildFromTemplate(trayMenuTemplate)
  tray?.setContextMenu(trayMenu)
}

// ─── Connection Management ──────────────────────────────

// Build a virtual local connection object from current config.
// The local server is never stored in the connections array — it's
// implicit when the open-webui package is installed.
const buildLocalConnection = (): Connection => {
  const port = CONFIG?.localServer?.port ?? 8080
  return {
    id: 'local',
    name: 'RomaWebUI',
    type: 'local',
    url: SERVER_URL || `http://127.0.0.1:${port}`
  }
}

// Resolve the default connection.  'local' is a virtual ID that
// synthesises a Connection on the fly; everything else is looked
// up in the persisted connections array (remote only).
const getDefaultConnection = async (): Promise<Connection | null> => {
  const config = await getConfig()
  if (!config.defaultConnectionId) return null
  if (config.defaultConnectionId === 'local') return buildLocalConnection()
  return config.connections.find((c) => c.id === config.defaultConnectionId) ?? null
}

// Resolve the URL for a connection, preferring the live SERVER_URL
// for local connections and normalising 0.0.0.0 to localhost.
const resolveConnectionUrl = (conn: Connection): string => {
  let url = conn.url
  if (conn.type === 'local' && SERVER_URL) url = SERVER_URL
  if (url.startsWith('http://0.0.0.0')) url = url.replace('http://0.0.0.0', 'http://localhost')
  return url
}

const connectTo = async (connection: Connection) => {
  let url = connection.url

  if (connection.type === 'local') {
    // Start local server if needed
    if (SERVER_STATUS !== 'started') {
      const started = await startServerHandler()
      if (!started) return null
    }
    url = SERVER_URL || connection.url

    // Wait for the server to actually be reachable before opening the view.
    // startServerHandler returns as soon as the process spawns, but the HTTP
    // endpoint might not be ready yet (especially on first launch).
    if (!SERVER_REACHABLE) {
      const maxWait = 120_000
      const poll = 2_000
      const t0 = Date.now()
      while (!SERVER_REACHABLE && Date.now() - t0 < maxWait) {
        await new Promise((r) => setTimeout(r, poll))
      }
      if (!SERVER_REACHABLE) {
        log.warn('connectTo: server did not become reachable within timeout')
        return null
      }
    }
  }

  // Normalize URL
  if (url.startsWith('http://0.0.0.0')) {
    url = url.replace('http://0.0.0.0', 'http://localhost')
  }

  return { url, connectionId: connection.id }
}

// ─── Server Lifecycle ───────────────────────────────────

// Active PTY data listener — when a MessagePort is connected, PTY data
// flows to the port. This disposable gets replaced on each pty:connect.
let activePtyDataDisposable: { dispose: () => void } | null = null

const startServerHandler = async (): Promise<boolean> => {
  if (SERVER_STATUS === 'starting' || SERVER_STATUS === 'started') {
    log.info('[server] Already running or starting, skipping duplicate start')
    return true
  }
  await stopServerHandler()
  SERVER_STATUS = 'starting'
  sendToRenderer('status:server', SERVER_STATUS)

  try {
    CONFIG = await getConfig()

    // `npm run dev` starts Open WebUI from its regular Node parent because
    // Electron's restricted Windows token cannot read the installed package
    // assets. Reuse that healthy local server instead of spawning a second one.
    const existingServerUrl = `http://127.0.0.1:${CONFIG?.localServer?.port ?? 8080}`
    if (await waitForUrl(existingServerUrl, 1, 0)) {
      SERVER_URL = existingServerUrl
      SERVER_PID = null
      SERVER_STATUS = 'started'
      SERVER_REACHABLE = true
      sendToRenderer('status:server', SERVER_STATUS)
      sendToRenderer('server:ready', { url: SERVER_URL })
      updateTray()
      return true
    }

    // The desktop launcher starts Python with the normal Windows user token.
    // Show the window while it warms up, without racing it with a second
    // Python server from Electron.
    if (process.env.ROMAWEBUI_EXTERNAL_BACKEND === '1') {
      const ready = await waitForUrl(existingServerUrl, 240, 500)
      if (!ready) throw new Error('Локальный сервер ещё не готов. Подробности — в журнале запуска.')
      SERVER_URL = existingServerUrl
      SERVER_PID = null
      SERVER_STATUS = 'started'
      SERVER_REACHABLE = true
      sendToRenderer('status:server', SERVER_STATUS)
      sendToRenderer('server:ready', { url: SERVER_URL })
      updateTray()
      return true
    }

    // Auto-update the open-webui pip package to latest before starting.
    // Only when autoUpdate is enabled (default) and no version pin is set.
    const autoUpdate = CONFIG?.localServer?.autoUpdate !== false
    const versionPin = CONFIG?.localServer?.version
    if (autoUpdate && !versionPin && isPackageInstalled('open-webui')) {
      try {
        log.info('[server] Auto-updating open-webui package to latest…')
        sendToRenderer('status:install', 'Updating Open WebUI…')
        await installPackage('open-webui', undefined, (status: string) => {
          sendToRenderer('status:install', status)
        })
        sendToRenderer('status:install', '')
        log.info('[server] Auto-update complete')
      } catch (e) {
        // Non-fatal — start the existing version if upgrade fails
        log.warn('[server] Auto-update failed, starting existing version:', e)
        sendToRenderer('status:install', '')
      }
    }

    const { url, pid } = await startServer(
      CONFIG?.localServer?.serveOnLocalNetwork ?? false,
      CONFIG?.localServer?.port ?? null
    )
    SERVER_URL = url
    SERVER_PID = pid
    // Cold starts can spend well over ten seconds on database migrations and
    // model/index initialization. Keep the server alive for the same two-minute
    // startup window used by the connection flow before reporting failure.
    const ready = await waitForUrl(SERVER_URL, 240, 500)
    if (!ready) {
      await stopAllServers()
      SERVER_URL = null
      SERVER_PID = null
      throw new Error('Open WebUI server did not become reachable. Check the server log for details.')
    }
    SERVER_STATUS = 'started'
    log.info('Server started:', SERVER_URL, SERVER_PID)
    sendToRenderer('status:server', SERVER_STATUS)

    // Auto-push PTY port so an already-open log panel picks up live output
    connectPtyPort(pid)
    updateTray()

    SERVER_REACHABLE = true
    sendToRenderer('server:ready', { url: SERVER_URL })
    updateTray()

    return true
  } catch (error) {
    log.error('Failed to start server:', error)
    SERVER_STATUS = 'failed'
    sendToRenderer('status:server', SERVER_STATUS)
    sendToRenderer('error', { message: `Failed to start server: ${error?.message}` })
    updateTray()
    return false
  }
}

// Active PTY data listeners — one per PID, replaced on each pty:connect for that PID
const activePtyDisposables: Map<number, { dispose: () => void }> = new Map()

/**
 * Creates a MessagePort-based channel between the Open WebUI child process and the renderer.
 * Supports multiple concurrent server processes — each identified by PID.
 *
 * Flow:
 *   process stdout/stderr → port1.postMessage → [transfer] → port2 (renderer) → xterm.write
 */
const connectPtyPort = (pid?: number): void => {
  const targetPid = pid ?? SERVER_PID
  if (!mainWindow) return

  const { port1, port2 } = new MessageChannelMain()

  if (!targetPid) {
    if (SERVER_STATUS === 'starting') {
      log.info('pty:connect — server is starting, no PID yet')
    } else {
      log.info('pty:connect — no active server')
      port1.postMessage({ type: 'output', data: '[No active server process]\r\n' })
    }
    mainWindow.webContents.postMessage('pty:port', { pid: 0 }, [port2])
    return
  }

  // Clean up previous connection for this PID
  activePtyDisposables.get(targetPid)?.dispose()
  activePtyDisposables.delete(targetPid)

  const serverProcess = getServerProcess(targetPid)
  log.info(`pty:connect — PID ${targetPid}, process exists: ${!!serverProcess}`)

  // Replay buffered output so renderer sees full history
  const buffer = getServerLog(targetPid)
  if (buffer?.length) {
    for (const chunk of buffer) {
      port1.postMessage({ type: 'output', data: chunk })
    }
  }

  // Process stdout/stderr → port1 → renderer
  if (serverProcess) {
    const forwardOutput = (data: Buffer | string) => {
      port1.postMessage({ type: 'output', data: data.toString() })
    }
    serverProcess.stdout?.on('data', forwardOutput)
    serverProcess.stderr?.on('data', forwardOutput)
    activePtyDisposables.set(targetPid, {
      dispose: () => {
        serverProcess.stdout?.off('data', forwardOutput)
        serverProcess.stderr?.off('data', forwardOutput)
      }
    })

    // The HTTP server does not need a terminal, but preserve stdin forwarding
    // for commands entered through the existing log panel.
    port1.on('message', (event) => {
      if (event.data?.type === 'input') serverProcess.stdin?.write(event.data.data)
    })
    port1.start()
  }

  // Transfer port2 to the renderer
  mainWindow.webContents.postMessage('pty:port', { pid: targetPid }, [port2])
}

/**
 * MessagePort channel for the Open Terminal PTY — read-only log viewer.
 */
let activeOpenTerminalDisposable: { dispose: () => void } | null = null

const connectOpenTerminalPtyPort = (): void => {
  if (!mainWindow) return

  const { port1, port2 } = new MessageChannelMain()

  const otPty = getOpenTerminalPty()
  if (!otPty) {
    port1.postMessage({ type: 'output', data: '[Open Terminal is not running]\r\n' })
    mainWindow.webContents.postMessage('open-terminal:pty:port', null, [port2])
    return
  }

  // Clean up previous
  activeOpenTerminalDisposable?.dispose()

  // Replay log buffer
  const buffer = getOpenTerminalLog()
  for (const chunk of buffer) {
    port1.postMessage({ type: 'output', data: chunk })
  }

  // Live data
  const disposable = otPty.onData((data: string) => {
    port1.postMessage({ type: 'output', data })
  })
  activeOpenTerminalDisposable = disposable

  port1.start()
  mainWindow.webContents.postMessage('open-terminal:pty:port', null, [port2])
}

/**
 * MessagePort channel for the llamacpp PTY — log viewer.
 */
let activeLlamaCppDisposable: { dispose: () => void } | null = null

const connectLlamaCppPtyPort = (): void => {
  if (!mainWindow) return

  const { port1, port2 } = new MessageChannelMain()

  const lsPty = getLlamaCppPty()
  if (!lsPty) {
    port1.postMessage({ type: 'output', data: '[llamacpp is not running]\r\n' })
    mainWindow.webContents.postMessage('llamacpp:pty:port', null, [port2])
    return
  }

  // Clean up previous
  activeLlamaCppDisposable?.dispose()

  // Replay log buffer
  const buffer = getLlamaCppLog()
  for (const chunk of buffer) {
    port1.postMessage({ type: 'output', data: chunk })
  }

  // Live data
  const disposable = lsPty.onData((data: string) => {
    port1.postMessage({ type: 'output', data })
  })
  activeLlamaCppDisposable = disposable

  port1.start()
  mainWindow.webContents.postMessage('llamacpp:pty:port', null, [port2])
}

const stopServerHandler = async (): Promise<boolean> => {
  try {
    await stopAllServers()
    if (SERVER_STATUS) {
      SERVER_STATUS = 'stopped'
      updateTray()
    }
    SERVER_REACHABLE = false
    SERVER_URL = null
    sendToRenderer('status:server', SERVER_STATUS)
    return true
  } catch (error) {
    log.error('Failed to stop server:', error)
    return false
  }
}

const resetAppHandler = async () => {
  try {
    await stopServerHandler()
    SERVER_STATUS = null
    // Stop Open Terminal if running
    try {
      await stopOpenTerminal()
      sendToRenderer('status:open-terminal', null)
    } catch (e) {
      log.warn('Failed to stop Open Terminal during reset:', e)
    }
    // Stop and uninstall llama.cpp if running
    try {
      await uninstallLlamaCpp()
      sendToRenderer('status:llamacpp', null)
    } catch (e) {
      log.warn('Failed to uninstall llama.cpp during reset:', e)
    }
    // Remove GPU crash marker so sandbox is re-tested on next launch
    try {
      if (existsSync(gpuCrashMarkerPath)) {
        unlinkSync(gpuCrashMarkerPath)
        log.info('GPU crash marker removed during reset')
      }
    } catch (e) {
      log.warn('Failed to remove GPU crash marker during reset:', e)
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await resetApp()
    CONFIG = await getConfig() // reload from defaults since config.json was deleted
    new Notification({ title: 'Open WebUI', body: 'Application has been reset.' }).show()
  } catch (error) {
    log.error('Failed to reset:', error)
    new Notification({ title: 'Open WebUI', body: `Reset failed: ${error.message}` }).show()
  }
}

// ─── Helpers ────────────────────────────────────────────

const sendToRenderer = (type: string, data?: any) => {
  mainWindow?.webContents.send('main:data', { type, data })
}

// ─── App Lifecycle ──────────────────────────────────────

// On affected Windows builds Electron needs --no-sandbox before JavaScript
// starts. Chromium's SingletonLock can then fail with ERROR_ACCESS_DENIED in
// development, which prevents the window from being created. The lock is only
// skipped for that dev-only workaround; packaged applications keep it.
const skipSingleInstanceLock = process.platform === 'win32' && isDev && process.argv.includes('--no-sandbox')
const gotTheLock = skipSingleInstanceLock || app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.setAboutPanelOptions({
    applicationName: 'RomaWebUI',
    iconPath: icon,
    applicationVersion: app.getVersion(),
    version: app.getVersion(),
    website: 'https://openwebui.com',
    copyright: `© ${new Date().getFullYear()} Open WebUI`
  })

  app.whenReady().then(async () => {
    // The Windows development workaround bypasses Chromium's instance lock.
    // A private local pipe still lets the desktop shortcut restore this exact
    // application, including a window that was closed to the system tray.
    if (process.env.ROMAWEBUI_LAUNCH_PIPE) {
      const activation = listenForDesktopActivation(process.env.ROMAWEBUI_LAUNCH_PIPE, () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore()
          mainWindow.show()
          mainWindow.focus()
        }
      })
      app.once('will-quit', () => activation.close())
    }
    CONFIG = await getConfig()
    loadSpotlightPosition()
    // Configuration may contain connection strings and API credentials. Keep
    // startup diagnostics useful without writing those values to the console.
    log.info('Configuration loaded')

    app.name = 'RomaWebUI'
    if (process.platform === 'darwin' && app.dock) {
      app.dock.setIcon(icon)
    }
    setAppUserModelId('com.openwebui.desktop')

    // ─── GPU Process Crash Recovery ──────────────────
    // If the GPU process exits fatally (e.g. sandbox init failure on
    // certain NVIDIA/Intel drivers), write a marker and relaunch with
    // --disable-gpu-sandbox so the user doesn't have to manually edit
    // shortcut targets (see issue #110).
    app.on('child-process-gone', (_event, details) => {
      if (details.type === 'GPU') {
        log.error(
          `GPU process gone: reason=${details.reason}, exitCode=${details.exitCode}`
        )

        // Only auto-recover from fatal crashes, not normal/clean exits
        if (
          details.reason === 'crashed' ||
          details.reason === 'launch-failed' ||
          details.reason === 'abnormal-exit'
        ) {
          if (!gpuSandboxDisabled) {
            log.info('Writing GPU crash marker and relaunching with --disable-gpu-sandbox')
            try {
              writeFileSync(gpuCrashMarkerPath, new Date().toISOString(), 'utf-8')
            } catch (e) {
              log.warn('Failed to write GPU crash marker:', e)
            }
            app.relaunch({ args: [...process.argv.slice(1), '--disable-gpu-sandbox'] })
            app.exit(0)
          } else if (!gpuSoftMode && process.env.WEBUI_ENABLE_GPU !== '1') {
            // Stage 2: the GPU sandbox is already off and the GPU process is
            // still dying, so hardware acceleration itself is unusable on this
            // machine. Switch to software rendering permanently and relaunch.
            log.info('GPU still failing — falling back to software rendering')
            try {
              writeFileSync(gpuSoftMarkerPath, new Date().toISOString(), 'utf-8')
            } catch (e) {
              log.warn('Failed to write software rendering marker:', e)
            }
            app.relaunch({ args: process.argv.slice(1) })
            app.exit(0)
          }
        }
      }
    })

    // If we previously set the GPU sandbox marker and this session
    // started successfully, log it so it's visible in diagnostics.
    if (gpuSandboxDisabled) {
      log.info('Running with GPU sandbox disabled (marker file present)')
    }

    // ─── Self-Signed / Untrusted Certificate Support ─
    // Allow connections to Open WebUI instances that use self-signed or
    // otherwise untrusted SSL certificates (issue #108). The user
    // explicitly configures the server URL, so trusting all certs is
    // acceptable — this matches the behaviour of VS Code, Postman, and
    // other Electron apps used in enterprise/self-hosted environments.
    app.on('certificate-error', (event, _webContents, url, error, certificate, callback) => {
      log.warn(
        `Certificate error: ${error} for ${url} ` +
        `(subject: ${certificate.subjectName}, issuer: ${certificate.issuerName})`
      )
      event.preventDefault()
      callback(true)
    })

    // Trust all certs on the default session (used by net.fetch() in
    // validateRemoteUrl / checkUrlAndOpen).
    session.defaultSession.setCertificateVerifyProc((_request, callback) => {
      callback(0) // 0 = verified/trusted
    })

    // Webviews use partitioned sessions (persist:connection-*). Each
    // new partition's session also needs to trust all certs.
    app.on('session-created', (newSession) => {
      newSession.setCertificateVerifyProc((_request, callback) => {
        callback(0)
      })

      // Grant media / notification permissions for webview partition sessions
      // so that auth flows, media capture, and notifications work correctly.
      newSession.setPermissionRequestHandler((_webContents, permission, callback) => {
        const allowed = ['media', 'mediaKeySystem', 'notifications', 'clipboard-read', 'clipboard-sanitized-write']
        callback(allowed.includes(permission))
      })
    })

    app.on('browser-window-created', (_, window) => {
      watchWindowShortcuts(window)

      // Auto-reload when the renderer process dies so the user doesn't
      // see a permanent blank/grey screen.
      window.webContents.on('render-process-gone', (_event, details) => {
        log.error(
          `Renderer process gone: reason=${details.reason}, exitCode=${details.exitCode}`
        )
        if (details.reason !== 'clean-exit') {
          window.webContents.reload()
        }
      })
    })

    // Log webview guest renderer crashes for diagnostics — the existing
    // 'crashed' listener in Content.svelte surfaces these to the user.
    //
    // For webview guests we also intercept navigation and popup events
    // so that external links open in the user's default browser instead
    // of navigating the webview or spawning a new Electron window (#165).
    app.on('web-contents-created', (_event, contents) => {
      contents.on('render-process-gone', (_e, details) => {
        if (details.reason !== 'clean-exit') {
          log.error(
            `WebContents render-process-gone: type=${contents.getType()}, ` +
            `reason=${details.reason}, exitCode=${details.exitCode}`
          )
        }
      })

      if (contents.getType() === 'webview') {
        // ── Popups (target="_blank" links) → open in default browser ──
        contents.setWindowOpenHandler(({ url }) => {
          openUrl(url)
          return { action: 'deny' }
        })

        // ── In-page navigation to a different origin → open externally ──
        // This catches regular link clicks (no target) that would navigate
        // the webview away from the Open WebUI instance.
        contents.on('will-navigate', (event, url) => {
          try {
            const currentOrigin = new URL(contents.getURL()).origin
            const targetOrigin = new URL(url).origin
            if (targetOrigin !== currentOrigin) {
              event.preventDefault()
              openUrl(url)
            }
          } catch {
            // Malformed URL — let it through so Chromium can handle/reject it
          }
        })

        // ── Native right-click context menu (#161) ──────────────────
        // Electron <webview> guests don't show a context menu by default,
        // which blocks right-click → Paste / Autofill / password-manager
        // integration on login pages.  Build a native menu with standard
        // editing actions, spell-check suggestions, and link handling.
        contents.on('context-menu', (_event, params) => {
          const menuItems: Electron.MenuItemConstructorOptions[] = []

          // Spell-check suggestions (if any)
          if (params.misspelledWord && params.dictionarySuggestions?.length) {
            for (const suggestion of params.dictionarySuggestions) {
              menuItems.push({
                label: suggestion,
                click: () => contents.replaceMisspelling(suggestion)
              })
            }
            menuItems.push({ type: 'separator' })
          }

          // Link handling
          if (params.linkURL) {
            menuItems.push({
              label: 'Open Link in Browser',
              click: () => openUrl(params.linkURL)
            })
            menuItems.push({
              label: 'Copy Link',
              click: () => clipboard.writeText(params.linkURL)
            })
            menuItems.push({ type: 'separator' })
          }

          // Editable field actions (input, textarea, contenteditable)
          if (params.isEditable) {
            menuItems.push(
              { label: 'Undo', role: 'undo', enabled: params.editFlags.canUndo },
              { label: 'Redo', role: 'redo', enabled: params.editFlags.canRedo },
              { type: 'separator' },
              { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
              { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
              { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
              { label: 'Select All', role: 'selectAll', enabled: params.editFlags.canSelectAll }
            )
          } else if (params.selectionText) {
            // Non-editable text selection
            menuItems.push(
              { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy }
            )
          }

          if (menuItems.length > 0) {
            Menu.buildFromTemplate(menuItems).popup()
          }
        })
      }
    })

    // ─── IPC Handlers ─────────────────────────────────

    const petWorkerScript = getCompanionScriptPath('pet_matching/worker.py')
    const petClient = new PetMatchingClient({
      python: join(getInstallDir(), 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python'),
      script: petWorkerScript
    })
    const petSessionDir = () => {
      const preferred = join(getUserDataPath(), 'pet-matching')
      const directory = writableDirectory(preferred) ? preferred : join(companionFallbackRoot(), 'pet-matching')
      if (!writableDirectory(directory)) throw new Error('Не удалось сохранить каталоги на этом компьютере.')
      return directory
    }
    ipcMain.handle('pet:status', () => petClient.run({ action: 'status' }))
    ipcMain.handle('pet:demo', () => petClient.run({ action: 'demo' }))
    ipcMain.handle('pet:import', (_event, data: ArrayBuffer, filename: string) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024) throw new Error('Выберите каталог не более 8 МБ.')
      return petClient.run({ action: 'import', filename: String(filename).slice(0, 250), data: Buffer.from(data).toString('base64') })
    })
    ipcMain.handle('pet:match', (_event, left, right) => petClient.run({ action: 'match', left, right }))
    ipcMain.handle('pet:export', async (_event, rows) => {
      const { csv } = await petClient.run({ action: 'export', rows })
      const choice = await dialog.showSaveDialog(mainWindow!, {
        title: 'Сохранить сопоставление товаров', defaultPath: 'Сопоставление зоотоваров.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      })
      if (choice.canceled || !choice.filePath) return null
      await require('node:fs/promises').writeFile(choice.filePath, csv, 'utf8')
      return choice.filePath
    })
    ipcMain.handle('pet:session:get', async () => {
      try { return JSON.parse(await readFile(join(petSessionDir(), 'session.json'), 'utf8')) }
      catch { return null }
    })
    let petSaveQueue = Promise.resolve()
    ipcMain.handle('pet:session:set', (_event, state) => {
      const serialized = JSON.stringify(state)
      if (Buffer.byteLength(serialized) > 24 * 1024 * 1024) throw new Error('Каталоги слишком велики для сохранения.')
      const operation = petSaveQueue.catch(() => {}).then(async () => {
        const target = join(petSessionDir(), 'session.json')
        await require('node:fs/promises').writeFile(target + '.tmp', serialized, 'utf8')
        await require('node:fs/promises').rename(target + '.tmp', target)
      })
      petSaveQueue = operation
      return operation
    })
    ipcMain.handle('pet:setup', async () => {
      await new Promise<void>((resolve, reject) => {
        execFile(join(getInstallDir(), 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python'),
          ['-m', 'pip', 'install', '-r', join(path.dirname(petWorkerScript), 'requirements.txt')],
          { windowsHide: true, timeout: 240000, maxBuffer: 2 * 1024 * 1024 },
          (error) => error ? reject(new Error('Не удалось подготовить модуль. Проверьте подключение к интернету.')) : resolve())
      })
      return petClient.run({ action: 'status' })
    })

    ipcMain.handle('get:version', () => app.getVersion())

    ipcMain.handle('app:info', () => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      username: require('os').userInfo().username,
      gpuSandboxDisabled
    }))

    ipcMain.handle('app:contentPreloadPath', () => {
      return `file://${join(__dirname, '../preload/content-preload.js')}`
    })

    ipcMain.handle('vision:open', () => {
      createVisionWindow()
      return true
    })
    ipcMain.handle('vision:status', () => startVisionService())
    ipcMain.handle('vision:install', () => installVisionService())
    ipcMain.handle('vision:detect', async (
      _event,
      imageBuffer: ArrayBuffer,
      filename = 'image.png',
      mimeType = 'image/png'
    ) => {
      const status = await startVisionService()
      if (!status.ready) {
        throw new Error(status.error ?? 'Локальный модуль YOLO недоступен. Нажмите «Подготовить YOLO».')
      }

      const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'image.png'
      const safeMimeType = String(mimeType).startsWith('image/') ? mimeType : 'image/png'
      const form = new FormData()
      form.append('image', new Blob([imageBuffer], { type: safeMimeType }), safeName)

      try {
        const response = await fetch(`${VISION_URL}/detect`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(90_000)
        })
        const payload = await response.json().catch(() => null)
        if (!response.ok) {
          throw new Error(payload?.detail ?? `YOLO не обработал изображение (HTTP ${response.status}).`)
        }
        return payload
      } catch (error) {
        const detail = error instanceof Error ? error.message : ''
        throw new Error(detail || 'Не удалось обработать изображение локальным YOLO.')
      }
    })

    ipcMain.handle('video:status', () => startVideoService())
    ipcMain.handle('video:install', () => installVideoService())
    ipcMain.handle('video:generate', async (
      _event,
      imageBuffer: ArrayBuffer,
      filename = 'portrait.jpg',
      mimeType = 'image/jpeg',
      text = ''
    ) => {
      const cleanText = String(text).trim()
      if (!cleanText || cleanText.length > 300) {
        throw new Error('Введите фразу длиной от 1 до 300 символов.')
      }
      if (!imageBuffer?.byteLength || imageBuffer.byteLength > 15 * 1024 * 1024) {
        throw new Error('Выберите изображение размером до 15 МБ.')
      }
      const status = await startVideoService()
      if (!status.ready) {
        throw new Error(status.error ?? 'Wav2Lip ещё не установлен. Нажмите «Подготовить Video».')
      }

      const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'portrait.jpg'
      const safeMimeType = String(mimeType).startsWith('image/') ? mimeType : 'image/jpeg'
      const audio = await renderPiperAudio(cleanText)
      if (!audio) throw new Error('Локальная озвучка не подготовила аудио для видео.')
      const form = new FormData()
      form.append('image', new Blob([imageBuffer], { type: safeMimeType }), safeName)
      form.append('audio', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'speech.wav')
      form.append('text', cleanText)

      let response
      try {
        response = await fetch(`${VIDEO_URL}/generate`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(300_000)
        })
      } catch (error) {
        log.error('video:generate request failed', error?.name, error?.cause?.code)
        throw new Error(error?.name === 'TimeoutError'
          ? 'Video не успело завершить генерацию. Попробуйте более короткую фразу.'
          : 'Связь с локальным Wav2Lip прервалась. Повторите попытку.')
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new Error(typeof payload?.detail === 'string' ? payload.detail : 'Wav2Lip не создал видео.')
      }
      const video = Buffer.from(await response.arrayBuffer())
      if (video.length < 1_000) throw new Error('Wav2Lip вернул пустое видео.')
      return {
        videoBase64: video.toString('base64'),
        mimeType: 'video/mp4',
        device: response.headers.get('x-roma-video-device') ?? status.device
      }
    })

    ipcMain.handle('voice-studio:open', () => {
      createVoiceStudioWindow()
      return true
    })
    ipcMain.handle('f5:status', () => startF5Service())
    ipcMain.handle('f5:install', () => installF5Service())
    ipcMain.handle('f5:settings', async () => {
      const state = await startF5Service()
      if (!state.available) return { voiceId: null }
      try {
        const response = await fetch(`${F5_URL}/settings`, { signal: AbortSignal.timeout(5_000) })
        return response.ok ? await response.json() : { voiceId: null }
      } catch {
        return { voiceId: null }
      }
    })
    ipcMain.handle('f5:settings:set', async (_event, voiceId: string | null) => {
      const state = await startF5Service()
      if (!state.available) return { voiceId: null, error: state.error ?? 'F5-TTS ещё не установлен.' }
      try {
        const response = await fetch(`${F5_URL}/settings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ voiceId: voiceId || null }),
          signal: AbortSignal.timeout(5_000)
        })
        return response.ok ? await response.json() : { voiceId: null, error: 'Не удалось сохранить выбор голоса.' }
      } catch {
        return { voiceId: null, error: 'Не удалось сохранить выбор голоса.' }
      }
    })
    ipcMain.handle('f5:voices', async () => {
      const state = await startF5Service()
      if (!state.available) return { voices: [], error: state.error ?? 'F5-TTS ещё не установлен.' }
      try {
        const response = await fetch(`${F5_URL}/voices`, { signal: AbortSignal.timeout(10_000) })
        return response.ok ? { voices: await response.json() } : { voices: [], error: 'Не удалось загрузить образцы голосов.' }
      } catch {
        return { voices: [], error: 'Не удалось связаться с локальным F5-TTS.' }
      }
    })
    ipcMain.handle('f5:upload', async (_event, audio: ArrayBuffer, name: string, transcript: string) => {
      const state = await startF5Service()
      if (!state.available) return { error: state.error ?? 'Сначала установите F5-TTS.' }
      try {
        const form = new FormData()
        const filename = name || 'reference.wav'
        const extension = filename.split('.').pop()?.toLowerCase()
        const uploadMimeType = ({
          wav: 'audio/wav',
          mp3: 'audio/mpeg',
          flac: 'audio/flac',
          ogg: 'audio/ogg'
        } as Record<string, string>)[extension ?? ''] ?? 'audio/wav'
        form.append('audio', new Blob([Buffer.from(audio)], { type: uploadMimeType }), filename)
        form.append('transcript', transcript || '')
        const response = await fetch(`${F5_URL}/voices`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
        const body = await response.json().catch(() => null)
        return response.ok ? { voice: body } : { error: body?.detail ?? 'Не удалось сохранить образец голоса.' }
      } catch {
        return { error: 'Не удалось сохранить образец голоса.' }
      }
    })
    ipcMain.handle('f5:delete', async (_event, voiceId: string) => {
      try {
        const response = await fetch(`${F5_URL}/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE', signal: AbortSignal.timeout(10_000) })
        if (!response.ok) return { error: 'Не удалось удалить образец голоса.' }
        return { deleted: true }
      } catch {
        return { error: 'Не удалось удалить образец голоса.' }
      }
    })
    ipcMain.handle('f5:speak', async (_event, text: string, voiceId?: string | null) => {
      const state = await startF5Service()
      if (!state.available) return { error: state.error ?? 'F5-TTS ещё не установлен.' }
      try {
        let selectedVoice = voiceId
        if (!selectedVoice) {
          const settings = await fetch(`${F5_URL}/settings`, { signal: AbortSignal.timeout(5_000) })
          if (settings.ok) selectedVoice = (await settings.json()).voiceId ?? null
        }
        if (!selectedVoice) return { error: 'Для «Моего голоса» сначала выберите сохранённый образец.' }
        const response = await fetch(`${F5_URL}/speak`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, voiceId: selectedVoice }),
          signal: AbortSignal.timeout(190_000)
        })
        if (!response.ok) return { error: 'Не удалось подготовить локальный голосовой ответ.' }
        const bytes = Buffer.from(await response.arrayBuffer())
        return { audioBase64: bytes.toString('base64'), mimeType: 'audio/wav' }
      } catch {
        return { error: 'Не удалось подготовить локальный голосовой ответ.' }
      }
    })

    ipcMain.handle('app:defaultDataPath', () => {
      return join(getUserDataPath(), 'data')
    })

    ipcMain.handle('app:installDir', () => {
      return getInstallDir()
    })

    ipcMain.handle('system:diskSpace', async () => {
      try {
        const stats = await statfs(getUserDataPath())
        return { free: stats.bavail * stats.bsize }
      } catch (error) {
        log.error('Failed to check disk space:', error)
        return { free: -1 }
      }
    })

    ipcMain.handle('get:config', () => getConfig())
    ipcMain.handle('set:config', async (_event, config) => {
      await setConfig(config)
      CONFIG = await getConfig()
      updateTray()
      voiceInputRecording = false
      registerShortcuts(CONFIG.globalShortcut, CONFIG.spotlightShortcut, CONFIG.voiceInputShortcut, CONFIG.callShortcut)
    })

    // Python/uv
    ipcMain.handle('install:python', async () => {
      try {
        sendToRenderer('status:install', 'Downloading Python…')
        const res = await installPython(undefined, (status: string) => {
          sendToRenderer('status:install', status)
        })
        sendToRenderer('status:python', res)
        return res
      } catch (error) {
        sendToRenderer('status:python', false)
        sendToRenderer('error', { message: error?.message ?? 'Python installation failed. Please check your internet connection and try again.' })
        return false
      }
    })

    ipcMain.handle('status:python', async () => {
      return (await isPythonInstalled()) && (await isUvInstalled())
    })

    // Package
    ipcMain.handle('install:package', async () => {
      try {
        CONFIG = await getConfig()
        const owuiVersion = CONFIG?.localServer?.version || undefined
        const otVersion = CONFIG?.openTerminal?.version || undefined

        sendToRenderer('status:install', 'Installing Open WebUI…')
        await installPackage('open-webui', owuiVersion, (status: string) => {
          sendToRenderer('status:install', status)
        })
        sendToRenderer('status:install', 'Installing Open Terminal…')
        await installPackage('open-terminal', otVersion, (status: string) => {
          sendToRenderer('status:install', status)
        }).catch((e) =>
          log.warn('open-terminal install failed (non-fatal):', e)
        )
        sendToRenderer('status:package', true)
        // Notify renderer of install state change
        sendToRenderer('packages:changed', {
          'open-webui': isPackageInstalled('open-webui')
        })
        // Auto-set local as default if no default configured
        const cfg = await getConfig()
        if (!cfg.defaultConnectionId) {
          cfg.defaultConnectionId = 'local'
          await setConfig(cfg)
          CONFIG = cfg
        }
        updateTray()
        return true
      } catch (error) {
        sendToRenderer('status:package', false)
        sendToRenderer('error', { message: error?.message ?? 'Package installation failed. Please check your internet connection and try again.' })
        return false
      }
    })

    ipcMain.handle('status:package', async () => isPackageInstalled('open-webui'))

    // Server
    ipcMain.handle('server:start', () => startServerHandler())
    ipcMain.handle('server:stop', () => stopServerHandler())
    ipcMain.handle('server:restart', async () => {
      await stopServerHandler()
      return startServerHandler()
    })
    ipcMain.handle('server:logs', () => (SERVER_PID ? getServerLog(SERVER_PID) : []))
    ipcMain.handle('server:logs:clear', () => clearAllServerLogs())

    // PTY MessagePort channel
    ipcMain.handle('pty:list', () => getServerPIDs())
    ipcMain.handle('pty:connect', (_event, pid?: number) => connectPtyPort(pid))
    ipcMain.handle('server:info', () => ({
      url: SERVER_URL,
      status: SERVER_STATUS,
      pid: SERVER_PID,
      reachable: SERVER_REACHABLE
    }))

    // Connections (remote only — local is virtual)
    ipcMain.handle('connections:list', async () => {
      const config = await getConfig()
      return config.connections
    })

    ipcMain.handle('connections:add', async (_event, connection: Connection) => {
      const config = await getConfig()
      config.connections.push(connection)
      if (!config.defaultConnectionId) {
        config.defaultConnectionId = connection.id
      }
      await setConfig(config)
      CONFIG = config
      updateTray()
      sendToRenderer('connections:changed', config.connections)
      return config.connections
    })

    ipcMain.handle('connections:remove', async (_event, id: string) => {
      const config = await getConfig()
      config.connections = config.connections.filter((c) => c.id !== id)
      if (config.defaultConnectionId === id) {
        config.defaultConnectionId = config.connections[0]?.id || 'local'
      }
      await setConfig(config)
      CONFIG = config
      updateTray()
      sendToRenderer('connections:changed', config.connections)
      return config.connections
    })

    ipcMain.handle('connections:update', async (_event, id: string, updates: Partial<Connection>) => {
      const config = await getConfig()
      const idx = config.connections.findIndex((c) => c.id === id)
      if (idx !== -1) {
        config.connections[idx] = { ...config.connections[idx], ...updates }
        await setConfig(config)
        CONFIG = config
        updateTray()
        sendToRenderer('connections:changed', config.connections)
      }
      return config.connections
    })

    ipcMain.handle('connections:setDefault', async (_event, id: string) => {
      const config = await getConfig()
      config.defaultConnectionId = id
      await setConfig(config)
      CONFIG = config
      updateTray()
    })

    ipcMain.handle('connections:connect', async (_event, id: string) => {
      // 'local' is a virtual connection — synthesize it
      if (id === 'local') {
        return await connectTo(buildLocalConnection())
      }
      const config = await getConfig()
      const conn = config.connections.find((c) => c.id === id)
      if (conn) {
        return await connectTo(conn)
      }
      return null
    })

    ipcMain.handle('validate:url', async (_event, url: string) => {
      return await validateRemoteUrl(url)
    })

    // Updater
    ipcMain.handle('updater:check', () => checkForUpdates())
    ipcMain.handle('updater:download', () => downloadUpdate())
    ipcMain.handle('updater:install', () => installUpdate())

    // Changelog
    ipcMain.handle('app:changelog', async () => {
      try {
        const changelogPath = app.isPackaged
          ? join(process.resourcesPath, 'CHANGELOG.md')
          : join(app.getAppPath(), 'CHANGELOG.md')
        return await readFile(changelogPath, 'utf-8')
      } catch {
        return null
      }
    })

    // Auth token relay from webview
    ipcMain.handle('app:setAuthToken', (_event, token: string) => {
      AUTH_TOKEN = token || null
      log.info('Auth token updated from webview')
    })

    // Misc
    ipcMain.handle('app:reset', () => resetAppHandler())

    // Spotlight
    ipcMain.handle('spotlight:submit', async (_event, query: string, images?: string[]) => {
      const conn = await getDefaultConnection()
      if (!conn) {
        mainWindow?.show()
        mainWindow?.focus()
        return
      }

      const url = resolveConnectionUrl(conn)

      // Build files payload from screenshot images
      const files = images?.map((dataUrl, i) => ({
        name: `screenshot-${Date.now()}-${i + 1}.png`,
        mimeType: 'image/png',
        dataUrl
      }))

      sendToRenderer('query', { query, connectionId: conn.id, url, files })

      spotlightWindow?.hide()
      // Show main window so it can receive and display the submitted query
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show()
        mainWindow.focus()
      }
    })
    ipcMain.handle('spotlight:close', () => {
      spotlightWindow?.hide()
    })

    // Persist bar offset within the fullscreen spotlight window
    ipcMain.handle('spotlight:savePosition', async (_event, offset: { x: number; y: number }) => {
      spotlightBarOffset = offset
      setConfig({ spotlightPosition: offset }).catch((err) =>
        log.warn('Failed to persist spotlight bar position:', err)
      )
    })

    // Capture a region of the screen (called from Spotlight renderer after drag)
    ipcMain.handle(
      'spotlight:captureRegion',
      async (_event, rect: { x: number; y: number; width: number; height: number }) => {
        try {
          // ── Permission check (macOS) ──
          if (process.platform === 'darwin') {
            const status = systemPreferences.getMediaAccessStatus('screen')
            if (status !== 'granted') {
              log.warn(`spotlight:captureRegion — screen recording permission: ${status}`)
              new Notification({
                title: 'Screen Recording Permission Required',
                body: 'Open WebUI needs Screen Recording access to capture screenshots. Please enable it in System Settings → Privacy & Security → Screen Recording, then restart the app.'
              }).show()
              // Open the correct System Preferences pane
              shell.openExternal(
                'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
              ).catch(() => {})
              return 'no-permission'
            }
          }

          // Make spotlight invisible (but don't hide it — hiding triggers macOS
          // window activation which brings up the main window behind it)
          spotlightWindow?.setOpacity(0)
          // Small delay to let the window fully disappear before capture
          await new Promise((r) => setTimeout(r, 150))

          const { screen } = require('electron')
          const cursorPoint = screen.getCursorScreenPoint()
          const display = screen.getDisplayNearestPoint(cursorPoint)
          const scaleFactor = display.scaleFactor || 1

          const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
              width: Math.round(display.bounds.width * scaleFactor),
              height: Math.round(display.bounds.height * scaleFactor)
            }
          })

          // Find the source matching this display
          const source =
            sources.find((s) => s.display_id === String(display.id)) || sources[0]
          if (!source) {
            spotlightWindow?.setOpacity(1)
            return null
          }

          const fullImage = source.thumbnail
          // Validate thumbnail is not empty (can happen without permission)
          if (fullImage.isEmpty()) {
            log.warn('spotlight:captureRegion — captured thumbnail is empty (likely no permission)')
            spotlightWindow?.setOpacity(1)
            return null
          }

          const cropped = fullImage.crop({
            x: Math.round(rect.x * scaleFactor),
            y: Math.round(rect.y * scaleFactor),
            width: Math.round(rect.width * scaleFactor),
            height: Math.round(rect.height * scaleFactor)
          })

          // Restore spotlight visibility
          if (spotlightWindow && !spotlightWindow.isDestroyed()) {
            spotlightWindow.setOpacity(1)
          }

          return cropped.toDataURL()
        } catch (err) {
          log.error('spotlight:captureRegion failed:', err)
          // Restore spotlight on error
          spotlightWindow?.setOpacity(1)
          return null
        }
      }
    )

    // ── Voice Input ─────────────────────────────────────

    ipcMain.handle('speech:speak', async (_event, rawText: unknown) => {
      const text = typeof rawText === 'string' ? rawText.trim().slice(0, 2000) : ''
      if (!text || process.platform !== 'win32') return { spoken: false }

      log.info('speech:speak', { characterCount: text.length })
      const audio = await renderPiperAudio(text, true)
      return audio ? { spoken: true, audioBase64: audio.toString('base64') } : { spoken: false }
    })

    ipcMain.handle('speech:stop', async () => {
      if (speechProcess && !speechProcess.killed) speechProcess.kill()
      speechProcess = null
    })

    // Check microphone permission (macOS)
    ipcMain.handle('voiceInput:micPermission', async () => {
      if (process.platform === 'darwin') {
        const status = systemPreferences.getMediaAccessStatus('microphone')
        if (status !== 'granted') {
          const granted = await systemPreferences.askForMediaAccess('microphone')
          return granted ? 'granted' : 'denied'
        }
        return 'granted'
      }
      return 'granted' // Windows/Linux don't need explicit permission
    })

    // Transcribe audio via the connected server's STT endpoint. Both the
    // compact dictation window and the continuous conversation mode use this
    // exact local-only request path.
    const transcribeConversationAudio = async (
      audioBuffer: ArrayBuffer,
      rendererToken?: string,
      audioMimeType?: string,
      localOnly = false
    ) => {
      try {
        const conn = localOnly ? buildLocalConnection() : await getDefaultConnection()
        if (!conn) throw new Error('No connection configured. Set up a connection in Settings first.')

        const connectionUrl = resolveConnectionUrl(conn)
        const url = localOnly ? localVoiceOrigin(connectionUrl) : connectionUrl

        // Use stored auth token (relayed from webview), fall back to renderer-provided or contentWindow
        let token = localOnly ? await signInForLocalVoice(url) : AUTH_TOKEN || rendererToken || ''
        if (!token) {
          // Scan all webContents to find the Open WebUI webview and read its token
          try {
            const { webContents: wc } = require('electron')
            const allContents = wc.getAllWebContents()
            for (const contents of allContents) {
              try {
                if (contents.getType() === 'webview' && !contents.isDestroyed()) {
                  const t = await contents.executeJavaScript(
                    `localStorage.getItem('token') || ''`
                  )
                  if (t) { token = t; break }
                }
              } catch {
                // Skip inaccessible webContents
              }
            }
          } catch {
            log.warn('voiceInput:transcribe — could not extract token from webviews')
          }
        }

        if (!token) {
          throw new Error('Not authenticated. Open a connection and sign in before using voice input.')
        }

        // Build multipart form data manually using Node.js
        const boundary = '----VoiceInput' + Date.now()
        const buffer = Buffer.from(audioBuffer)
        const requestedMimeType = audioMimeType?.split(';', 1)[0]?.trim().toLowerCase()
        const supportedFormats: Record<string, { mimeType: string; filenameExtension: string }> = {
          'audio/webm': { mimeType: 'audio/webm', filenameExtension: 'webm' },
          'audio/ogg': { mimeType: 'audio/ogg', filenameExtension: 'ogg' },
          'audio/mp4': { mimeType: 'audio/mp4', filenameExtension: 'm4a' },
          'audio/mpeg': { mimeType: 'audio/mpeg', filenameExtension: 'mp3' },
          'audio/flac': { mimeType: 'audio/flac', filenameExtension: 'flac' },
          'audio/wav': { mimeType: 'audio/wav', filenameExtension: 'wav' },
          'audio/x-wav': { mimeType: 'audio/wav', filenameExtension: 'wav' }
        }
        const audioFormat = supportedFormats[requestedMimeType ?? ''] ?? supportedFormats['audio/wav']
        const filename = `recording-${Date.now()}.${audioFormat.filenameExtension}`

        const header = [
          `--${boundary}`,
          `Content-Disposition: form-data; name="file"; filename="${filename}"`,
          `Content-Type: ${audioFormat.mimeType}`,
          '',
          ''
        ].join('\r\n')

        const language = [
          '',
          `--${boundary}`,
          'Content-Disposition: form-data; name="language"',
          '',
          'ru'
        ].join('\r\n')
        const footer = `\r\n--${boundary}--\r\n`
        const headerBuf = Buffer.from(header, 'utf-8')
        const languageBuf = Buffer.from(language, 'utf-8')
        const footerBuf = Buffer.from(footer, 'utf-8')
        const body = Buffer.concat([headerBuf, buffer, languageBuf, footerBuf])

        const response = await fetch(`${url}/api/v1/audio/transcriptions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`
          },
          body,
          ...(localOnly ? { redirect: 'error', signal: AbortSignal.timeout(120_000) } as const : {})
        })

        if (!response.ok) {
          const text = await response.text().catch(() => '')
          throw new Error(`Transcription failed (HTTP ${response.status}). ${text || 'Check that your server has Speech-to-Text configured.'}`)
        }

        const result = await response.json()
        if (!result?.text?.trim()) {
          throw new Error('Локальный модуль распознавания не вернул текст. Проверьте, что сервис речи Open WebUI запущен и выбрана русская модель Whisper.')
        }
        return result
      } catch (error: any) {
        log.error('voiceInput:transcribe failed:', error)
        new Notification({
          title: 'Voice Input Failed',
          body: error?.message || 'Transcription failed. Check logs for details.'
        }).show()
        throw error
      }
    }

    ipcMain.handle('voiceInput:transcribe', async (_event, audioBuffer: ArrayBuffer, rendererToken?: string) => {
      return transcribeConversationAudio(audioBuffer, rendererToken)
    })

    ipcMain.handle('voice:transcribe', async (
      _event,
      audioBuffer: ArrayBuffer,
      rendererToken?: string,
      audioMimeType?: string
    ) => {
      return transcribeConversationAudio(audioBuffer, rendererToken, audioMimeType)
    })

    ipcMain.handle('voice:transcribe-local', async (
      _event,
      audioBuffer: ArrayBuffer,
      rendererToken?: string,
      audioMimeType?: string
    ) => {
      return transcribeConversationAudio(audioBuffer, rendererToken, audioMimeType, true)
    })

    ipcMain.handle('voice:reply-local', (_event, messages: unknown) =>
      requestLocalVoiceReply(resolveConnectionUrl(buildLocalConnection()), messages)
    )

    // Voice input completed — deliver text to chat
    ipcMain.handle('voiceInput:done', async (_event, text: string) => {
      voiceInputRecording = false
      playChime(false)
      if (voiceInputWindow && !voiceInputWindow.isDestroyed()) {
        voiceInputWindow.hide()
      }

      if (!text?.trim()) return

      // Deliver text through the same path as Spotlight
      const conn = await getDefaultConnection()
      if (!conn) {
        mainWindow?.show()
        mainWindow?.focus()
        return
      }

      const url = resolveConnectionUrl(conn)
      sendToRenderer('query', { query: text.trim(), connectionId: conn.id, url })

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show()
        mainWindow.focus()
      }
    })

    // Voice input window requests close
    ipcMain.handle('voiceInput:close', () => {
      voiceInputRecording = false
      playChime(false)
      if (voiceInputWindow && !voiceInputWindow.isDestroyed()) {
        voiceInputWindow.hide()
      }
    })

    // Voice input error
    ipcMain.handle('voiceInput:error', (_event, message: string) => {
      log.warn('Voice input error:', message)
      voiceInputRecording = false
      new Notification({
        title: 'Voice Input Error',
        body: message || 'An unknown error occurred with voice input.'
      }).show()
    })

    // Open Terminal
    ipcMain.handle('open-terminal:start', async () => {
      try {
        sendToRenderer('status:open-terminal', 'starting')
        const result = await startOpenTerminal(CONFIG?.openTerminal?.port ?? null, (status) => {
          sendToRenderer('status:open-terminal-setup', status)
        })
        sendToRenderer('status:open-terminal', 'started')
        sendToRenderer('open-terminal:ready', result)
        // Notify webview to register terminal server at system level
        sendToRenderer('connections:terminal', {
          action: 'add',
          url: result.url,
          key: result.apiKey
        })
        return result
      } catch (error) {
        log.error('Failed to start Open Terminal:', error)
        sendToRenderer('status:open-terminal', 'failed')
        sendToRenderer('error', { message: `Open Terminal failed: ${error?.message}` })
        return null
      }
    })

    ipcMain.handle('open-terminal:stop', async () => {
      try {
        const info = getOpenTerminalInfo()
        await stopOpenTerminal()
        sendToRenderer('status:open-terminal', 'stopped')
        // Notify webview to unregister terminal server
        if (info.url) {
          sendToRenderer('connections:terminal', {
            action: 'remove',
            url: info.url
          })
        }

        return true
      } catch (error) {
        log.error('Failed to stop Open Terminal:', error)
        return false
      }
    })

    ipcMain.handle('open-terminal:info', () => getOpenTerminalInfo())
    ipcMain.handle('open-terminal:status', () => isPackageInstalled('open-terminal'))
    ipcMain.handle('open-terminal:pty:connect', () => connectOpenTerminalPtyPort())

    // llama.cpp
    ipcMain.handle('llamacpp:setup', async () => {
      try {
        sendToRenderer('status:llamacpp', 'setting-up')
        const binary = await setupLlamaCpp((status) => {
          sendToRenderer('status:llamacpp-setup', status)
        })
        sendToRenderer('status:llamacpp', 'ready')
        return binary
      } catch (error) {
        log.error('Failed to setup llamacpp:', error)
        sendToRenderer('status:llamacpp', 'failed')
        sendToRenderer('error', { message: `llamacpp setup failed: ${error?.message}` })
        return null
      }
    })

    ipcMain.handle('llamacpp:start', async () => {
      try {
        sendToRenderer('status:llamacpp', 'starting')
        const result = await startLlamaCpp((status) => {
          sendToRenderer('status:llamacpp-setup', status)
        })
        sendToRenderer('status:llamacpp', 'started')
        sendToRenderer('llamacpp:ready', result)
        // Notify webview to register llama-server as OpenAI endpoint
        if (result.url) {
          sendToRenderer('connections:openai', {
            action: 'add',
            url: `${result.url}/v1`,
            config: { provider: 'llama.cpp', connection_type: 'local' }
          })
          // Refresh model list after backend registers the endpoint
          setTimeout(() => sendToRenderer('models:refresh'), 1000)
        }

        return result
      } catch (error) {
        log.error('Failed to start llamacpp:', error)
        sendToRenderer('status:llamacpp', 'failed')
        sendToRenderer('error', { message: `llamacpp failed: ${error?.message}` })
        return null
      }
    })

    ipcMain.handle('llamacpp:stop', async () => {
      try {
        const info = getLlamaCppInfo()
        await stopLlamaCpp()
        sendToRenderer('status:llamacpp', 'stopped')
        // Notify webview to unregister llama-server
        if (info.url) {
          sendToRenderer('connections:openai', {
            action: 'remove',
            url: `${info.url}/v1`
          })
          // Refresh model list after removing endpoint
          setTimeout(() => sendToRenderer('models:refresh'), 500)
        }

        return true
      } catch (error) {
        log.error('Failed to stop llamacpp:', error)
        return false
      }
    })

    ipcMain.handle('llamacpp:info', () => getLlamaCppInfo())
    ipcMain.handle('llamacpp:logs', () => getLlamaCppLog())
    ipcMain.handle('llamacpp:pty:connect', () => connectLlamaCppPtyPort())

    ipcMain.handle('llamacpp:uninstall', async () => {
      try {
        const info = getLlamaCppInfo()
        await uninstallLlamaCpp()
        sendToRenderer('status:llamacpp', null)
        // Unregister OpenAI endpoint if it was running
        if (info.url) {
          sendToRenderer('connections:openai', {
            action: 'remove',
            url: `${info.url}/v1`
          })
          setTimeout(() => sendToRenderer('models:refresh'), 500)
        }
        await setConfig({ llamaCpp: { ...CONFIG?.llamaCpp, enabled: false } })
        CONFIG = await getConfig()
        return true
      } catch (error) {
        log.error('Failed to uninstall llamacpp:', error)
        return false
      }
    })

    // Hugging Face models
    ipcMain.handle('huggingface:models:list', () => listModels())
    ipcMain.handle('huggingface:models:dir', () => getModelsDir())
    ipcMain.handle('huggingface:models:delete', (_event, repo: string, filename: string) => {
      return deleteModel(repo, filename)
    })
    ipcMain.handle('huggingface:models:cancel', (_event, repo?: string, filename?: string) => {
      cancelDownload(repo, filename)
      return true
    })
    ipcMain.handle('huggingface:search', async (_event, query: string, token?: string) => {
      return searchModels(query, token)
    })
    ipcMain.handle('huggingface:repo:files', async (_event, repo: string, token?: string) => {
      return getRepoFiles(repo, token)
    })
    ipcMain.handle('huggingface:models:download', async (_event, repo: string, filename: string, token?: string, expectedSize?: number) => {
      try {
        sendToRenderer('status:huggingface-download', { repo, filename, status: 'downloading', percent: 0 })
        const filepath = await downloadModel(repo, filename, (progress) => {
          sendToRenderer('status:huggingface-download', {
            repo, filename,
            status: 'downloading',
            percent: progress.percent,
            downloadedBytes: progress.downloadedBytes,
            totalBytes: progress.totalBytes
          })
        }, token, expectedSize)
        sendToRenderer('status:huggingface-download', { repo, filename, status: 'done', filepath })
        return filepath
      } catch (error) {
        log.error('Failed to download model:', error)
        sendToRenderer('status:huggingface-download', { repo, filename, status: 'failed', error: error?.message })
        sendToRenderer('error', { message: `Model download failed: ${error?.message}` })
        return null
      }
    })

    ipcMain.handle('package:version', (_event, packageName: string) => getPackageVersion(packageName))
    ipcMain.handle('package:uninstall', async (_event, packageName: string) => {
      const result = uninstallPackage(packageName)
      // Notify renderer of install state change
      sendToRenderer('packages:changed', {
        'open-webui': isPackageInstalled('open-webui')
      })
      updateTray()
      return result
    })

    ipcMain.handle('dialog:selectFolder', async () => {
      const result = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openDirectory']
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    })

    ipcMain.handle('app:launchAtLogin:get', () => {
      return app.getLoginItemSettings().openAtLogin
    })
    ipcMain.handle('app:launchAtLogin:set', (_event, enabled: boolean) => {
      app.setLoginItemSettings({ openAtLogin: enabled })
    })

    ipcMain.handle('open:browser', async (_event, { url }) => {
      if (!url) throw new Error('No URL provided')
      let normalizedUrl = url
      if (normalizedUrl.startsWith('http://0.0.0.0')) {
        normalizedUrl = normalizedUrl.replace('http://0.0.0.0', 'http://localhost')
      }
      await openUrl(normalizedUrl)
    })

    ipcMain.handle('open:path', async (_event, folderPath: string) => {
      if (!folderPath) throw new Error('No path provided')
      await shell.openPath(folderPath)
    })

    ipcMain.handle('notification', async (_event, { title, body }) => {
      new Notification({ title, body }).show()
    })

    ipcMain.handle('llamacpp:check-update', async () => {
      try {
        return await checkLlamaCppUpdate()
      } catch (error) {
        log.error('Failed to check llamacpp update:', error)
        throw error
      }
    })

    ipcMain.handle('llamacpp:update', async () => {
      try {
        sendToRenderer('status:llamacpp', 'setting-up')
        const result = await updateLlamaCpp((status) => {
          sendToRenderer('status:llamacpp-setup', status)
        })
        sendToRenderer('status:llamacpp', 'ready')
        return result
      } catch (error) {
        log.error('Failed to update llamacpp:', error)
        sendToRenderer('status:llamacpp', 'failed')
        sendToRenderer('error', { message: `llamacpp update failed: ${error?.message}` })
        throw error
      }
    })

    // ─── Startup ──────────────────────────────────────

    // Create tray
    const trayIcon = nativeImage.createFromPath(icon)
    tray = new Tray(trayIcon.resize({ width: 16, height: 16 }))
    tray.setToolTip('RomaWebUI')
    updateTray()



    // Global shortcut
    registerShortcuts(CONFIG.globalShortcut, CONFIG.spotlightShortcut, CONFIG.voiceInputShortcut, CONFIG.callShortcut)

    // Enable screen capture
    session.defaultSession.setDisplayMediaRequestHandler(
      (request, callback) => {
        desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
          callback({ video: sources[0], audio: 'loopback' })
        })
      },
      { useSystemPicker: true }
    )

    // Validate stale PIDs from previous crash
    validateOpenTerminalProcess()
    validateLlamaCppProcess()

    // Auto-start Open Terminal if previously enabled
    if (CONFIG?.openTerminal?.enabled) {
      try {
        sendToRenderer('status:open-terminal', 'starting')
        const result = await startOpenTerminal(CONFIG?.openTerminal?.port ?? null, (status) => {
          sendToRenderer('status:open-terminal-setup', status)
        })
        sendToRenderer('status:open-terminal', 'started')
        sendToRenderer('open-terminal:ready', result)
      } catch (error) {
        log.error('Auto-start Open Terminal failed:', error)
        sendToRenderer('status:open-terminal', 'failed')
      }
    }

    // Auto-start llama.cpp if previously enabled
    if (CONFIG?.llamaCpp?.enabled) {
      try {
        sendToRenderer('status:llamacpp', 'starting')
        const result = await startLlamaCpp((status) => {
          sendToRenderer('status:llamacpp-setup', status)
        })
        sendToRenderer('status:llamacpp', 'started')
        sendToRenderer('llamacpp:ready', result)
      } catch (error) {
        log.error('Auto-start llama.cpp failed:', error)
        sendToRenderer('status:llamacpp', 'failed')
      }
    }

    // Migrate legacy local connection entries out of the connections array
    if (CONFIG.connections.some((c) => c.type === 'local')) {
      CONFIG.connections = CONFIG.connections.filter((c) => c.type !== 'local')
      // Preserve 'local' as default if it was the default
      if (!CONFIG.defaultConnectionId || CONFIG.defaultConnectionId === 'local') {
        CONFIG.defaultConnectionId = 'local'
      }
      await setConfig(CONFIG)
      log.info('Migrated legacy local connection entry from connections array')
    }

    // Check if already configured, auto-connect to default
    const defaultConn = await getDefaultConnection()
    if (defaultConn) {
      createMainWindow()
      const result = await connectTo(defaultConn)
      if (result) sendToRenderer('connection:open', result)
    } else {
      createMainWindow()
    }

    // Initialize auto-updater
    if (mainWindow) {
      initUpdater(mainWindow)
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
      else {
        mainWindow?.show()
        mainWindow?.focus()
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('before-quit', async () => {
    isQuiting = true
    await stopLlamaCpp()
    await stopOpenTerminal()
    await stopServerHandler()
    globalShortcut.unregisterAll()
    mainWindow = null
    contentWindow = null
    if (spotlightWindow && !spotlightWindow.isDestroyed()) {
      spotlightWindow.destroy()
    }
    spotlightWindow = null
    if (voiceInputWindow && !voiceInputWindow.isDestroyed()) {
      voiceInputWindow.destroy()
    }
    voiceInputWindow = null
    if (visionWindow && !visionWindow.isDestroyed()) {
      visionWindow.destroy()
    }
    visionWindow = null
    try { visionProcess?.kill() } catch {}
    visionProcess = null
    if (voiceStudioWindow && !voiceStudioWindow.isDestroyed()) {
      voiceStudioWindow.destroy()
    }
    voiceStudioWindow = null
    try { f5Process?.kill() } catch {}
    f5Process = null
    try { videoProcess?.kill() } catch {}
    videoProcess = null
    tray?.destroy()
    tray = null
  })
}
