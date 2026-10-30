<script lang="ts">
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { connections, config } from '../stores'
  import Connections from './Main/Connections.svelte'
  import Settings from './Main/Settings.svelte'
  import RomaShell from './RomaShell.svelte'
  import type { RomaWorkspace } from '../roma/workspaces'

  let visible = $state(false)
  let activeWorkspace = $state<RomaWorkspace>('chat')
  let activeConnectionName = $state('')
  const browserFirst = true

  onMount(async () => {
    connections.set(await window.electronAPI.getConnections())
    config.set(await window.electronAPI.getConfig())
    window.setTimeout(() => {
      visible = true
    }, 50)
  })
</script>

{#if visible}
  <RomaShell {activeWorkspace} onSelectWorkspace={(workspace) => (activeWorkspace = workspace)}>
    <div class="h-full min-h-0" class:hidden={activeWorkspace !== 'chat'} aria-hidden={activeWorkspace !== 'chat'}>
      <Connections
        sidebarOpen={false}
        {browserFirst}
        isChatWorkspace={activeWorkspace === 'chat'}
        bind:activeConnectionName
        onOpenSettings={() => (activeWorkspace = 'settings')}
      />
    </div>

    {#if activeWorkspace === 'voice'}
      <section class="flex h-full items-center justify-center bg-[#01031d] px-8 text-center" data-roma-workspace="voice" in:fade={{ duration: 140 }}>
        <div>
          <p class="text-sm uppercase tracking-[0.28em] text-[#7fc3ff]">RomaAI</p>
          <h1 class="mt-3 text-4xl font-semibold">Voice</h1>
          <p class="mt-3 text-white/60">Голосовой режим готовится…</p>
        </div>
      </section>
    {:else if activeWorkspace === 'foto'}
      <section class="flex h-full items-center justify-center bg-[#01031d] px-8 text-center" data-roma-workspace="foto" in:fade={{ duration: 140 }}>
        <div>
          <p class="text-sm uppercase tracking-[0.28em] text-[#7fc3ff]">RomaAI</p>
          <h1 class="mt-3 text-4xl font-semibold">Foto</h1>
          <p class="mt-3 text-white/60">Локальное распознавание готовится…</p>
        </div>
      </section>
    {:else if activeWorkspace === 'settings'}
      <section class="h-full overflow-hidden bg-[#01031d] p-6" data-roma-workspace="settings" in:fade={{ duration: 140 }}>
        <div class="h-full overflow-hidden rounded-[28px] border border-[#5593ed]/30 bg-[#081b48] shadow-2xl">
          <Settings onClose={() => (activeWorkspace = 'chat')} />
        </div>
      </section>
    {/if}
  </RomaShell>
{/if}
