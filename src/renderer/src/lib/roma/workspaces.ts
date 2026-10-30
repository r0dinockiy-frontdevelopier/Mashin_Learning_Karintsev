export type RomaWorkspace = 'chat' | 'voice' | 'foto' | 'settings'

export type RomaNavItem = {
  id: RomaWorkspace
  label: string
}

export const ROMA_NAV_ITEMS: RomaNavItem[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'voice', label: 'Voice' },
  { id: 'foto', label: 'Foto' }
]
