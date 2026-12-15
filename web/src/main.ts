import { mount } from 'svelte'
import 'tailwindcss/preflight.css'
import App from './App.svelte'

async function request(payload: Record<string, unknown>) {
  const response = await fetch('/api/pet', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(75000)
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Сервис недоступен.')
  return result
}

Object.assign(window, { electronAPI: {
  getPetMatchingStatus: () => request({ action: 'status' }),
  preparePetMatching: () => request({ action: 'status' }),
  getPetMatchingDemo: () => request({ action: 'demo' }),
  getPetMatchingSession: () => request({ action: 'session:get' }),
  savePetMatchingSession: (state: unknown) => request({ action: 'session:set', state }),
  matchPetCatalogs: (left: unknown, right: unknown) => request({ action: 'match', left, right }),
  importPetCatalog: (data: ArrayBuffer, filename: string) => {
    const bytes = new Uint8Array(data)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return request({ action: 'import', data: btoa(binary), filename })
  },
  exportPetMatches: async (rows: unknown) => {
    const { csv } = await request({ action: 'export', rows })
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'Сопоставление зоотоваров.csv'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return anchor.download
  }
} })

mount(App, { target: document.getElementById('app')! })
