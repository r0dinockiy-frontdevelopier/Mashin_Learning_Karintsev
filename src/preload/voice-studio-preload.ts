import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getStatus: () => ipcRenderer.invoke('f5:status'),
  install: () => ipcRenderer.invoke('f5:install'),
  listVoices: () => ipcRenderer.invoke('f5:voices'),
  uploadVoice: (audio: ArrayBuffer, name: string, transcript: string) =>
    ipcRenderer.invoke('f5:upload', audio, name, transcript),
  deleteVoice: (voiceId: string) => ipcRenderer.invoke('f5:delete', voiceId),
  getSettings: () => ipcRenderer.invoke('f5:settings'),
  setVoice: (voiceId: string | null) => ipcRenderer.invoke('f5:settings:set', voiceId),
  speak: (text: string, voiceId?: string | null) => ipcRenderer.invoke('f5:speak', text, voiceId)
}

contextBridge.exposeInMainWorld('voiceStudioAPI', api)
