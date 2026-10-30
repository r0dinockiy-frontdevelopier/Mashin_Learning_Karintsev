<script lang="ts">
  import type { Snippet } from 'svelte'
  import romaLogo from '../../assets/roma-webui-logo.png'
  import { ROMA_NAV_ITEMS, type RomaWorkspace } from '../roma/workspaces'

  interface Props {
    activeWorkspace: RomaWorkspace
    onSelectWorkspace: (workspace: RomaWorkspace) => void
    children: Snippet
  }

  let { activeWorkspace, onSelectWorkspace, children }: Props = $props()
</script>

<div class="roma-shell h-full w-full overflow-hidden bg-[#01031d] text-white">
  <aside class="roma-shell__sidebar flex h-full w-[min(27vw,360px)] min-w-[230px] flex-col bg-gradient-to-b from-[#061c55] via-[#061544] to-[#32055e]">
    <div class="rounded-br-[34px] bg-[#082b83] px-7 py-6 shadow-[0_12px_28px_rgba(0,0,0,0.2)]">
      <div class="flex items-center gap-4">
        <img class="h-12 w-12 object-contain" src={romaLogo} alt="Логотип RomaAI" />
        <span class="text-3xl font-medium tracking-tight">RomaAI</span>
      </div>
    </div>

    <nav class="mt-3 flex flex-col" aria-label="Разделы RomaAI">
      {#each ROMA_NAV_ITEMS as item}
        <button
          class="rounded-br-[28px] px-8 py-4 text-left text-2xl font-medium transition {activeWorkspace === item.id
            ? 'bg-[#071b56] text-white shadow-[inset_4px_0_0_#46a2ff]'
            : 'bg-transparent text-white/90 hover:bg-[#061b51]'}"
          aria-current={activeWorkspace === item.id ? 'page' : undefined}
          onclick={() => onSelectWorkspace(item.id)}
        >
          {item.label}
        </button>
      {/each}
    </nav>

    <div class="mt-auto">
      <button
        class="w-full rounded-tr-[28px] bg-[#0a3a9a] px-8 py-5 text-left text-2xl font-medium text-white transition hover:bg-[#124aaf] {activeWorkspace === 'settings' ? 'ring-2 ring-inset ring-[#6eb8ff]' : ''}"
        aria-current={activeWorkspace === 'settings' ? 'page' : undefined}
        onclick={() => onSelectWorkspace('settings')}
      >
        Settings
      </button>
    </div>
  </aside>

  <main class="roma-shell__content h-full min-w-0 flex-1 overflow-hidden">
    {@render children()}
  </main>
</div>

<style>
  .roma-shell {
    display: grid;
    grid-template-columns: minmax(230px, min(27vw, 360px)) minmax(0, 1fr);
  }

  @media (max-width: 760px) {
    .roma-shell {
      grid-template-columns: 96px minmax(0, 1fr);
    }

    .roma-shell__sidebar {
      min-width: 0;
      width: 96px;
    }

    .roma-shell__sidebar span,
    .roma-shell__sidebar button {
      font-size: 0;
    }

    .roma-shell__sidebar button {
      min-height: 60px;
    }
  }
</style>
