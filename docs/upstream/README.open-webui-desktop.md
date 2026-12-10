# Open WebUI Desktop

[![Version](https://img.shields.io/github/v/release/open-webui/desktop?label=version&color=%2331c48d)](https://github.com/open-webui/desktop/releases)
[![Downloads](https://img.shields.io/github/downloads/open-webui/desktop/total?color=%23764abc)](https://github.com/open-webui/desktop/releases)
[![Discord](https://img.shields.io/discord/1170866489302188073?label=discord&color=%235865F2)](https://discord.gg/open-webui)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

![Open WebUI Desktop](./demo.png)

Your AI, right on your desktop. [Open WebUI](https://github.com/open-webui/open-webui) as a native app. Run models locally or connect to any server. No Docker, no terminal, no setup. Download, launch, chat.

> [!WARNING]
> **Early Alpha.** Things move fast and stuff might break. [Report bugs](https://github.com/open-webui/desktop/issues) or [come hang out on Discord](https://discord.gg/open-webui).

## Download

| Platform | Installer |
|----------|-----------|
| macOS (Apple Silicon) | [**Download .dmg**](https://github.com/open-webui/desktop/releases/latest/download/open-webui-arm64.dmg) |
| macOS (Intel) | [**Download .dmg**](https://github.com/open-webui/desktop/releases/latest/download/open-webui-x64.dmg) |
| Windows x64 | [**Download .exe**](https://github.com/open-webui/desktop/releases/latest/download/open-webui-x64-setup.exe) |
| Windows ARM64 | [**Download .exe**](https://github.com/open-webui/desktop/releases/latest/download/open-webui-arm64-setup.exe) |
| Linux x64 (AppImage) | [**Download .AppImage**](https://github.com/open-webui/desktop/releases/latest/download/open-webui_x64.AppImage) |
| Linux x64 (Debian/Ubuntu) | [**Download .deb**](https://github.com/open-webui/desktop/releases/latest/download/open-webui_amd64.deb) |
| Linux x64 (Snap) | [**Download .snap**](https://github.com/open-webui/desktop/releases/latest/download/open-webui_amd64.snap) |
| Linux x64 (Flatpak) | [**Download .flatpak**](https://github.com/open-webui/desktop/releases/latest/download/open-webui.flatpak) |
| Linux ARM64 (AppImage) | [**Download .AppImage**](https://github.com/open-webui/desktop/releases/latest/download/open-webui_arm64.AppImage) |
| Linux ARM64 (Debian/Ubuntu) | [**Download .deb**](https://github.com/open-webui/desktop/releases/latest/download/open-webui_arm64.deb) |

Internet required on first launch. After that, everything works offline. [All releases →](https://github.com/open-webui/desktop/releases)

## How It Works

🖥️ **Run locally.** The app runs Open WebUI on your machine. You can optionally enable the built-in llama.cpp engine to download and run models offline. Nothing leaves your computer.

☁️ **Connect remotely.** Point the app at any Open WebUI server. Switch between multiple connections from the sidebar.

Use both at the same time.

## Highlights

- ⚡ **Spotlight.** Hit `Shift+Cmd+I` (macOS) or `Shift+Ctrl+I` (Windows/Linux) to summon a floating chat bar over whatever you're doing. Drag to screenshot anything on screen.
- 🎙️ **Voice input.** System-wide push-to-talk. Press the shortcut from any app to record, and your speech is transcribed and sent to your chat automatically.
- 🧠 **Local inference.** Optionally run models entirely on your hardware via the built-in llama.cpp engine. Your data never leaves your machine.
- 🎯 **One-click setup.** Launch and connect to a server in seconds. Local models can be enabled from the settings.
- 🔌 **Multiple connections.** Juggle servers and switch between them instantly.
- 🔄 **Auto-updates.** New releases land in the background.
- 📡 **Offline-ready.** No internet needed after initial setup.
- 💻 **Cross-platform.** macOS, Windows, and Linux.

## RomaWebUI: локальные дополнения

- **Зрение (YOLO) прямо в чате.** Нажмите «Фото» рядом с полем сообщения и выберите изображение — текст писать не нужно. Фото отправляется только в локальный YOLO на `127.0.0.1`; в текущем чате появятся исходник, размеченная копия и количество объектов. Модель `yolo11n` устанавливается один раз в `%APPDATA%\open-webui\vision-python`, а вес хранится в `%APPDATA%\open-webui\yolo-models`.
- **Голос (Piper и F5-TTS) прямо у поля ввода.** Кнопка микрофона ведёт непрерывный разговор. Рядом находится «Голос: Piper»: в нём можно оставить обычную локальную озвучку или с явным согласием загрузить, выбрать и удалить личный образец для F5-TTS. Если F5-TTS временно не отвечает, RomaWebUI автоматически озвучит ответ через Piper. Образцы хранятся только в `%APPDATA%\open-webui\f5-voices`.
- **RTX 3050 Laptop GPU, 4 ГБ.** YOLO работает на CUDA и при ошибке переходит на CPU. F5-TTS может не поместиться в 4 ГБ видеопамяти: в таком случае сервис автоматически использует CPU, поэтому первая озвучка может занять заметно больше времени.
- Для первого скачивания моделей нужен интернет; распознавание объектов и синтез речи после этого выполняются локально. Оба вспомогательных сервиса слушают только адрес `127.0.0.1` и не доступны из локальной сети.

## System Requirements

|  | Local Models | Remote Only |
|--|-------------|-------------|
| **Disk** | 5 GB+ | ~500 MB |
| **RAM** | 16 GB+ | 4 GB |
| **OS** | macOS 12+, Windows 10+, modern Linux (glibc 2.28+) | Same |

> [!NOTE]
> Local models need serious RAM (7B ≈ 8 GB, 13B ≈ 16 GB). Lighter machine? Connect to a remote server instead.

## Privacy

No telemetry. No tracking. No phone-home. Your conversations stay on your machine. Period.

## Community

- 💬 [Discord](https://discord.gg/open-webui) - Come hang out
- 🐛 [Issues](https://github.com/open-webui/desktop/issues) - Report bugs or request features
- 🌐 [Open WebUI](https://github.com/open-webui/open-webui) - The main project
- 📖 [Docs](https://docs.openwebui.com) - Full documentation

## Contributing

```bash
npm install
npm run dev
```

### Running locally

| Command | What it does |
|---------|--------------|
| `npm run dev` | Builds and launches the desktop app. Wraps `electron-vite dev` with extra diagnostics — if the Electron window fails to start, it tells you why and how to recover instead of exiting silently. |
| `npm run dev:vite` | Plain `electron-vite dev`, no wrapper. |
| `npm run backend` | Starts **only** the Python backend and opens it in your browser. Use this when the desktop window won't open, or when you just want the web UI. |

### Environment variables

The app passes everything in `config.json` → `envVars` to the Python server. Two variables
are handled by the app itself:

| Variable | Default | Meaning |
|----------|---------|---------|
| `WEBUI_ENABLE_GPU` | unset | `1` = always keep hardware acceleration. `0` = force software rendering. Unset = automatic fallback after repeated GPU crashes. |
| `ELECTRON_RUN_AS_NODE` | — | Removed automatically at startup. If it leaks in from your terminal or CI, `electron.exe` degrades into plain Node.js and the app dies with a confusing `Cannot read properties of undefined (reading 'isPackaged')`. |

### Troubleshooting: the window doesn't open

`npm run dev` builds the app, then launches `electron.exe` as a **separate process**.
If that process crashes, `electron-vite` exits without reporting anything, so the
terminal looks like this:

```
starting electron app...

PS C:\...>
```

`npm run dev` diagnoses this for you. If you still see a silent exit:

1. **Check whether the backend came up** — open <http://127.0.0.1:8080>. The Python
   server frequently outlives the GUI, and the full interface works in a browser.
2. **Read the crash reason** — Windows records the failing module and exception code:
   ```powershell
   Get-WinEvent -FilterHashtable @{LogName='Application'; Id=1000; StartTime=(Get-Date).AddMinutes(-5)} |
     Format-List TimeCreated, Message
   ```
   `0xc0000005` usually means a graphics driver or a security/overlay product
   (Radmin, RivaTuner, some antivirus DLLs) injected into `electron.exe`.
3. **Force software rendering** — this bypasses most GPU driver crashes:
   ```powershell
   $env:WEBUI_ENABLE_GPU = "0"
   npm run dev
   ```
4. **Fall back to the browser** — always works, regardless of the GPU or drivers:
   ```bash
   npm run backend
   ```

See [CHANGELOG.md](CHANGELOG.md) for release history. Licensed under [AGPL-3.0](LICENSE).
