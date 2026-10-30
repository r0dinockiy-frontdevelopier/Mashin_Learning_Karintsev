import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'

if (process.platform === 'linux') {
  process.env.ELECTRON_DISABLE_SANDBOX = '1'
}

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          'content-preload': resolve(__dirname, 'src/preload/content-preload.ts'),
          'spotlight-preload': resolve(__dirname, 'src/preload/spotlight-preload.ts'),
          'voice-input-preload': resolve(__dirname, 'src/preload/voice-input-preload.ts'),
          'vision-preload': resolve(__dirname, 'src/preload/vision-preload.ts'),
          'voice-studio-preload': resolve(__dirname, 'src/preload/voice-studio-preload.ts')
        }
      }
    }
  },
  renderer: {
    // Bind explicitly to IPv4. On some Windows setups Vite selects the IPv6
    // loopback address (::1), while Electron resolves localhost to 127.0.0.1.
    // The renderer then never becomes ready and the initially hidden window
    // is never shown.
    server: {
      host: '127.0.0.1'
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          spotlight: resolve(__dirname, 'src/renderer/spotlight.html'),
          'voice-input': resolve(__dirname, 'src/renderer/voice-input.html'),
          vision: resolve(__dirname, 'src/renderer/vision.html'),
          'voice-studio': resolve(__dirname, 'src/renderer/voice-studio.html')
        }
      }
    },
    plugins: [tailwindcss(), svelte()]
  }
})
