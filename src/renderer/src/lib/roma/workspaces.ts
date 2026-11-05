export type RomaWorkspace = 'chat' | 'voice' | 'foto' | 'video' | 'settings'

export type RomaNavItem = {
  id: RomaWorkspace
  label: string
}

export const ROMA_NAV_ITEMS: RomaNavItem[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'voice', label: 'Voice' },
  { id: 'foto', label: 'Foto' },
  { id: 'video', label: 'Video' }
]
