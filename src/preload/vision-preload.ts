import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getStatus: () => ipcRenderer.invoke('vision:status'),
  install: () => ipcRenderer.invoke('vision:install')
}

contextBridge.exposeInMainWorld('visionAPI', api)
