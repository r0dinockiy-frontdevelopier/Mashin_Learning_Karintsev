<script lang="ts">
  import Products from '../../src/renderer/src/lib/components/RomaProductsWorkspace.svelte'
  import logo from '../../src/renderer/src/assets/roma-webui-logo.png'
</script>

<div class="shell">
  <aside>
    <div class="brand"><img src={logo} alt="Логотип RomaAI" /><span>RomaAI</span></div>
    <div class="active">Зоотовары</div>
    <p>Сопоставление каталогов<br />Ozon и Wildberries</p>
  </aside>
  <main><Products /></main>
</div>

<style>
  @font-face { font-family: Archivo; src: url('../../src/renderer/src/lib/assets/fonts/Archivo-Variable.ttf'); font-display: swap; }
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; font-family: Archivo, Arial, sans-serif; background: #0d121c; color: #e4e9f2; }
  :global(button), :global(input), :global(select) { font: inherit; }
  :global(.sr-only) { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .shell { display: flex; height: 100dvh; }
  aside { width: 250px; flex-shrink: 0; background: linear-gradient(#061c55, #061544 50%, #32055e); }
  .brand { display: flex; align-items: center; gap: 16px; padding: 26px; border-radius: 0 0 34px 0; background: #082b83; font-size: 30px; }
  .brand img { width: 42px; height: 42px; }
  .active { margin-top: 20px; padding: 20px 26px; border-left: 4px solid #46a2ff; border-radius: 0 0 28px 0; background: #071b56; font-size: 22px; }
  aside p { padding: 20px 26px; color: #a7b5cf; font-size: 13px; line-height: 1.7; }
  main { flex: 1; min-width: 0; height: 100%; }
  @media (max-width: 760px) { aside { display: none; } }
</style>
