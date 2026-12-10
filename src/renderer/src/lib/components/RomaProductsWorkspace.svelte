<script lang="ts">
  import { onMount } from 'svelte'
  import { getPetResultPage, type PetResultFilter } from '../roma/pet-results'
  import type {
    PetCatalog,
    PetMatchRow,
    PetMatchResult,
    PetSession
  } from '../../../../shared/pet-matching'

  let left = $state<PetCatalog | null>(null)
  let right = $state<PetCatalog | null>(null)
  let result = $state<PetMatchResult | null>(null)
  let leftInput: HTMLInputElement
  let rightInput: HTMLInputElement
  let ready = $state(false)
  let busy = $state(true)
  let message = $state('Проверяю модуль сопоставления…')
  let failed = $state(false)
  let filter = $state<PetResultFilter>('all')
  let query = $state('')
  let page = $state(1)
  let expanded = $state<string | null>(null)
  let helpOpen = $state(false)
  let report = $state<any>(null)
  const labels = {
    match: 'Совпадение',
    review: 'Проверить',
    unmatched: 'Не найдено',
    accepted: 'Подтверждено',
    rejected: 'Отклонено'
  }
  const percent = (n: number) => `${(n * 100).toFixed(1)}%`
  const money = (n: number | null) =>
    n === null
      ? 'Цена не указана'
      : new Intl.NumberFormat('ru-RU', {
          style: 'currency',
          currency: 'RUB',
          maximumFractionDigits: 2
        }).format(n)
  const errorText = (e: unknown) =>
    (e instanceof Error ? e.message : String(e)).replace(
      /^Error invoking remote method '[^']+':\s*(Error:\s*)?/,
      ''
    )
  const counts = $derived.by(() => {
    const rows = result?.rows ?? []
    return {
      match: rows.filter((r) => r.status === 'match' || r.status === 'accepted').length,
      review: rows.filter((r) => r.status === 'review').length,
      unmatched: rows.filter((r) => r.status === 'unmatched' || r.status === 'rejected').length
    }
  })
  const view = $derived(getPetResultPage(result?.rows ?? [], filter, query, page))
  function setFilter(value: PetResultFilter) {
    filter = value
    page = 1
    expanded = null
  }
  function toggleRow(id: string) {
    expanded = expanded === id ? null : id
  }

  async function persist() {
    const state: PetSession = {
      version: 1,
      left: $state.snapshot(left),
      right: $state.snapshot(right),
      result: $state.snapshot(result)
    }
    try {
      await window.electronAPI.savePetMatchingSession(state)
    } catch {
      message += ' Не удалось сохранить сессию; перед закрытием выгрузите CSV.'
    }
  }

  async function loadFile(file: File | null, side: 'left' | 'right') {
    if (!file || busy) return
    if (file.size > 8 * 1024 * 1024) {
      message = 'Каталог должен быть не больше 8 МБ.'
      failed = true
      return
    }
    busy = true
    failed = false
    message = `Читаю ${file.name}…`
    try {
      const catalog = await window.electronAPI.importPetCatalog(await file.arrayBuffer(), file.name)
      if (side === 'left') left = catalog
      else right = catalog
      result = null
      page = 1
      expanded = null
      message = `Загружено товаров: ${catalog.products.length}.`
      await persist()
    } catch (e) {
      message = errorText(e)
      failed = true
    } finally {
      busy = false
    }
  }

  async function analyse() {
    if (!left || !right) return
    busy = true
    failed = false
    message = 'Сопоставляю названия и проверяю характеристики товаров…'
    try {
      result = await window.electronAPI.matchPetCatalogs(
        $state.snapshot(left.products),
        $state.snapshot(right.products)
      )
      filter = 'all'
      query = ''
      page = 1
      expanded = null
      message = `Обработано ${result.rows.length} товаров. Спорные пары оставлены для вашей проверки.`
      await persist()
    } catch (e) {
      message = errorText(e)
      failed = true
    } finally {
      busy = false
    }
  }

  async function demo() {
    busy = true
    failed = false
    message = 'Загружаю учебные каталоги…'
    try {
      const data = await window.electronAPI.getPetMatchingDemo()
      left = data.left
      right = data.right
      result = null
      await analyse()
    } catch (e) {
      message = errorText(e)
      failed = true
    } finally {
      busy = false
    }
  }

  async function setup() {
    busy = true
    failed = false
    message = 'Подготавливаю модуль сопоставления…'
    try {
      const status = await window.electronAPI.preparePetMatching()
      ready = status.ready
      report = status.evaluation
      message = 'Модуль готов. Загрузите каталоги или запустите учебный пример.'
    } catch (e) {
      message = errorText(e)
      failed = true
    } finally {
      busy = false
    }
  }

  async function exportResult() {
    if (!result) return
    busy = true
    failed = false
    try {
      const file = await window.electronAPI.exportPetMatches($state.snapshot(result.rows))
      if (file) message = `Результат сохранён: ${file}`
    } catch (e) {
      message = errorText(e)
      failed = true
    } finally {
      busy = false
    }
  }

  async function decide(row: PetMatchRow, status: 'accepted' | 'rejected') {
    row.status = status
    message =
      status === 'accepted'
        ? 'Пара подтверждена. Решение сохранено.'
        : 'Пара отклонена. Решение сохранено.'
    await persist()
  }

  async function choose(row: PetMatchRow, id: string) {
    const candidate = row.candidates.find((c) => c.rightId === id)
    if (!candidate || candidate.rightId === row.rightId) return
    row.rightId = candidate.rightId
    row.rightTitle = candidate.rightTitle
    row.rightPrice = candidate.price
    row.score = candidate.score
    row.reasons = candidate.reasons.concat(
      'Кандидат выбран вручную. Подтвердите пару после проверки.'
    )
    row.status = 'review'
    message = 'Кандидат выбран. Проверьте характеристики и подтвердите пару.'
    await persist()
  }

  onMount(() => {
    void (async () => {
      const [status, saved] = await Promise.allSettled([
        window.electronAPI.getPetMatchingStatus(),
        window.electronAPI.getPetMatchingSession()
      ])
      if (status.status === 'fulfilled') {
        ready = status.value.ready
        report = status.value.evaluation
        message = 'Загрузите два каталога или начните с учебного примера.'
      } else {
        failed = true
        message = errorText(status.reason)
      }
      if (saved.status === 'fulfilled' && saved.value?.version === 1) {
        left = saved.value.left
        right = saved.value.right
        result = saved.value.result
        if (result && ready) message = 'Восстановлены каталоги и сохранённые решения.'
      }
      busy = false
    })()
  })
</script>

{#snippet icon(name: string, size = 18)}
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {#if name === 'catalog'}<path d="M4 5h12v15H4zM8 2h12v15M8 9h4M8 13h4" />
    {:else if name === 'upload'}<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4" />
    {:else if name === 'download'}<path d="M12 4v12m-4-4 4 4 4-4M4 16v4h16v-4" />
    {:else if name === 'arrow'}<path d="M4 12h16m-6-6 6 6-6 6" />
    {:else if name === 'swap'}<path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4" />
    {:else if name === 'check'}<path d="m5 12 4 4L19 6" />
    {:else if name === 'clock'}<circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" />
    {:else if name === 'search'}<circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
    {:else if name === 'chevron'}<path d="m9 5 7 7-7 7" />
    {:else if name === 'minus'}<path d="M6 12h12" />
    {:else if name === 'close'}<path d="m6 6 12 12M6 18 18 6" />
    {:else if name === 'info'}<circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" />
    {:else if name === 'shield'}<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z" /><path
        d="m8 12 3 3 5-5"
      />
    {:else if name === 'play'}<path d="m9 5 11 7-11 7z" />
    {:else if name === 'file'}<path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4" />{/if}
  </svg>
{/snippet}

<section class="products-workspace" data-roma-workspace="products" aria-busy={busy}>
  <div class="products-content">
    <header class="page-header">
      <div>
        <div class="breadcrumb">
          {@render icon('catalog', 15)}<span>Зоотовары</span><span class="crumb-separator">/</span
          ><span>Работа с каталогами</span>
        </div>
        <h1>Сопоставление каталогов</h1>
        <p class="lead">Одинаковые товары на разных площадках — в одном рабочем пространстве.</p>
      </div>
      <div class="header-actions">
        <span class="local-badge" class:available={ready}
          ><span></span>{ready ? 'Модель готова' : 'Проверка модели'}</span
        ><button
          class="icon-button help-toggle"
          aria-label="Формат файлов и работа модели"
          aria-expanded={helpOpen}
          onclick={() => (helpOpen = !helpOpen)}>{@render icon('info')}</button
        >
      </div>
    </header>
    <ol class="workflow" aria-label="Этапы сопоставления">
      <li class:complete={!!left && !!right}>
        <span
          >{#if left && right}{@render icon('check', 12)}{:else}1{/if}</span
        >Загрузите каталоги
      </li>
      <li class:complete={!!result}>
        <span
          >{#if result}{@render icon('check', 12)}{:else}2{/if}</span
        >Сопоставьте товары
      </li>
      <li><span>3</span>Проверьте результат</li>
    </ol>

    <div class="catalog-grid">
      {#each ['left', 'right'] as side, index}
        {@const catalog = side === 'left' ? left : right}
        <section class="catalog-card" aria-label={`Каталог ${index === 0 ? 'A' : 'B'}`}>
          <div class="card-top">
            <span class="catalog-avatar" class:second={index === 1}>{index === 0 ? 'A' : 'B'}</span>
            <div class="catalog-heading">
              <h2>Каталог {index === 0 ? 'A' : 'B'}</h2>
              <p>{index === 0 ? 'Исходные товары' : 'Предложения для поиска'}</p>
            </div>
            {#if catalog}<span class="item-count">{catalog.products.length} товаров</span>{/if}
          </div>
          <div class="catalog-file">
            {@render icon(catalog ? 'file' : 'upload', 17)}
            <div>
              <p title={catalog?.name}>{catalog?.name || 'Файл ещё не выбран'}</p>
              <span
                >{catalog
                  ? 'Каталог загружен и готов к сравнению'
                  : 'CSV или XLSX · до 2000 товаров · до 8 МБ'}</span
              >
            </div>
            <button
              class="file-button"
              disabled={busy || !ready}
              onclick={() => (side === 'left' ? leftInput : rightInput).click()}
              >{catalog ? 'Заменить' : 'Выбрать файл'}</button
            >
          </div>
          {#if catalog?.warnings.length}<details class="import-warnings">
              <summary>Предупреждения при импорте: {catalog.warnings.length}</summary
              >{#each catalog.warnings as warning}<p>{warning}</p>{/each}
            </details>{/if}
        </section>
      {/each}
    </div>
    <input
      class="file-input"
      bind:this={leftInput}
      type="file"
      accept=".csv,.xlsx"
      aria-label="Каталог A"
      onchange={(e) => {
        void loadFile(e.currentTarget.files?.[0] ?? null, 'left')
        e.currentTarget.value = ''
      }}
    />
    <input
      class="file-input"
      bind:this={rightInput}
      type="file"
      accept=".csv,.xlsx"
      aria-label="Каталог B"
      onchange={(e) => {
        void loadFile(e.currentTarget.files?.[0] ?? null, 'right')
        e.currentTarget.value = ''
      }}
    />
    <div class="action-row">
      <button class="primary" disabled={busy || !ready || !left || !right} onclick={analyse}
        >{@render icon('swap', 17)}{busy ? 'Обработка…' : 'Сопоставить товары'}<span
          class="primary-arrow">{@render icon('arrow', 16)}</span
        ></button
      ><button class="secondary demo-button" disabled={busy || !ready} onclick={demo}
        >{@render icon('play', 14)}Учебный пример</button
      >{#if result}<button class="secondary export-button" disabled={busy} onclick={exportResult}
          >{@render icon('download', 16)}Экспорт CSV</button
        >{/if}
    </div>
    <div class="status-line" class:error={failed} role="status">
      {#if busy}<span class="spinner"></span>{:else}{@render icon(
          failed ? 'info' : 'check',
          15
        )}{/if}<span>{message}</span>{#if !ready && !busy}<button onclick={setup}
          >Подготовить модуль {@render icon('arrow', 14)}</button
        >{/if}
    </div>

    {#if result}
      <div class="stats" aria-label="Сводка решений и фильтры">
        {#each [{ id: 'all', label: 'Всего товаров', value: result.rows.length, detail: 'в исходном каталоге', symbol: 'catalog' }, { id: 'match', label: 'Совпадения', value: counts.match, detail: 'включая подтверждённые', symbol: 'check' }, { id: 'review', label: 'Нужна проверка', value: counts.review, detail: 'требуют вашего решения', symbol: 'clock' }, { id: 'unmatched', label: 'Без совпадения', value: counts.unmatched, detail: 'включая отклонённые', symbol: 'minus' }] as stat}
          <button
            class="stat-card {stat.id}"
            class:active={filter === stat.id}
            aria-pressed={filter === stat.id}
            onclick={() => setFilter(stat.id as PetResultFilter)}
            ><span class="stat-label"
              >{stat.label}<span class="stat-symbol">{@render icon(stat.symbol, 16)}</span></span
            ><strong>{stat.value}<span class="stat-arrow">{@render icon('arrow', 15)}</span></strong
            ><span class="stat-detail">{stat.detail}</span></button
          >
        {/each}
      </div>
      <section class="results" aria-label="Результаты сопоставления">
        <div class="result-toolbar">
          <div class="result-heading">
            <h2>Найденные соответствия</h2>
            <span class="result-count">{view.total}</span>
          </div>
          <div class="result-controls">
            <label class="search-box"
              >{@render icon('search', 16)}<span class="sr-only">Поиск по товарам</span><input
                bind:value={query}
                oninput={() => {
                  page = 1
                  expanded = null
                }}
                placeholder="Название или артикул"
              />{#if query}<button
                  aria-label="Очистить поиск"
                  onclick={() => {
                    query = ''
                    page = 1
                  }}>{@render icon('close', 13)}</button
                >{/if}</label
            ><label class="filter-box"
              ><span class="sr-only">Фильтр решений</span><select
                value={filter}
                onchange={(e) => setFilter(e.currentTarget.value as PetResultFilter)}
                ><option value="all">Все решения</option><option value="match">Совпадения</option
                ><option value="review">Нужна проверка</option><option value="unmatched"
                  >Без совпадения</option
                ><option value="accepted">Подтверждено вручную</option><option value="rejected"
                  >Отклонено вручную</option
                ></select
              ></label
            >
          </div>
        </div>
        <div class="table-scroll">
          <table class="match-table">
            <thead
              ><tr
                ><th scope="col">ТОВАР В КАТАЛОГЕ A</th><th scope="col"
                  >СООТВЕТСТВИЕ В КАТАЛОГЕ B</th
                ><th scope="col" class="score-col">ОЦЕНКА</th><th scope="col" class="status-col"
                  >РЕШЕНИЕ</th
                ><th scope="col" class="expand-col"><span class="sr-only">Детали пары</span></th
                ></tr
              ></thead
            ><tbody>
              {#each view.rows as row (row.leftId)}
                <tr class:selected={expanded === row.leftId} data-pet-status={row.status}>
                  <td
                    ><button
                      class="product-title"
                      aria-expanded={expanded === row.leftId}
                      aria-controls={`pet-details-${encodeURIComponent(row.leftId)}`}
                      onclick={() => toggleRow(row.leftId)}
                      title={row.leftTitle}>{row.leftTitle}</button
                    >
                    <div class="product-meta">
                      <span title={row.leftId}>{row.leftId}</span><span>{money(row.leftPrice)}</span
                      >
                    </div></td
                  >
                  <td
                    ><p class="right-title" class:muted={!row.rightTitle} title={row.rightTitle}>
                      {row.rightTitle || 'Подходящего товара нет'}
                    </p>
                    {#if row.rightId}<div class="product-meta">
                        <span title={row.rightId}>{row.rightId}</span><span
                          >{money(row.rightPrice)}</span
                        >
                      </div>{:else}<span class="no-match-note">Проверьте причины в деталях</span
                      >{/if}</td
                  >
                  <td class="score-cell"
                    >{#if row.score > 0}<span>{percent(row.score)}</span>
                      <div class="score-track">
                        <i style={`width:${Math.min(100, Math.max(0, row.score * 100))}%`}></i>
                      </div>{:else}<span class="muted">—</span>{/if}</td
                  >
                  <td
                    ><span class="decision {row.status}"
                      >{@render icon(
                        row.status === 'match' || row.status === 'accepted'
                          ? 'check'
                          : row.status === 'review'
                            ? 'clock'
                            : row.status === 'rejected'
                              ? 'close'
                              : 'minus',
                        12
                      )}{labels[row.status]}</span
                    ></td
                  >
                  <td class="expand-cell"
                    ><button
                      class="icon-button expand-button"
                      class:expanded={expanded === row.leftId}
                      aria-label={`Детали пары ${row.leftId}`}
                      aria-expanded={expanded === row.leftId}
                      aria-controls={`pet-details-${encodeURIComponent(row.leftId)}`}
                      onclick={() => toggleRow(row.leftId)}>{@render icon('chevron', 16)}</button
                    ></td
                  >
                </tr>
                {#if expanded === row.leftId}
                  <tr class="detail-row" id={`pet-details-${encodeURIComponent(row.leftId)}`}
                    ><td colspan="5"
                      ><div class="pair-details">
                        <div class="full-pair">
                          <div>
                            <span>ТОВАР A</span>
                            <p>{row.leftTitle}</p>
                          </div>
                          <div>
                            <span>ТОВАР B</span>
                            <p>{row.rightTitle || 'Подходящего товара нет'}</p>
                          </div>
                        </div>
                        <div class="reasons-panel">
                          <p class="detail-eyebrow">ПРОВЕРКА ХАРАКТЕРИСТИК</p>
                          <h3>Почему выбрана эта пара</h3>
                          <ul>
                            {#each row.reasons as reason}<li
                                class:positive={reason.includes('совпадает')}
                              >
                                {@render icon(
                                  reason.includes('совпадает') ? 'check' : 'info',
                                  14
                                )}<span>{reason}</span>
                              </li>{/each}
                          </ul>
                          {#if row.rightId}<div class="decision-actions">
                              {#if row.status !== 'accepted'}<button
                                  class="confirm-button"
                                  disabled={busy}
                                  onclick={() => decide(row, 'accepted')}
                                  >{@render icon('check', 15)}Подтвердить пару</button
                                >{/if}{#if row.status !== 'rejected'}<button
                                  class="reject-button"
                                  disabled={busy}
                                  onclick={() => decide(row, 'rejected')}
                                  >{@render icon('close', 14)}Отклонить</button
                                >{/if}
                            </div>{/if}
                        </div>
                        <div class="candidates-panel">
                          <p class="detail-eyebrow">КАТАЛОГ B</p>
                          <h3>Другие кандидаты</h3>
                          {#if row.candidates.length > 1 && row.status !== 'unmatched'}<p
                              class="candidate-hint"
                            >
                              Выберите предложение, затем подтвердите пару.
                            </p>
                            <div class="candidate-list">
                              {#each row.candidates as candidate}<button
                                  class="candidate"
                                  class:current={candidate.rightId === row.rightId}
                                  aria-pressed={candidate.rightId === row.rightId}
                                  disabled={busy}
                                  onclick={() => choose(row, candidate.rightId)}
                                  ><span class="candidate-indicator"
                                    >{#if candidate.rightId === row.rightId}{@render icon(
                                        'check',
                                        11
                                      )}{/if}</span
                                  ><span class="candidate-copy"
                                    ><span title={candidate.rightTitle}>{candidate.rightTitle}</span
                                    ><small>{candidate.rightId}</small></span
                                  ><strong>{percent(candidate.score)}</strong></button
                                >{/each}
                            </div>{:else}<p class="candidate-hint">
                              Других подходящих предложений не найдено.
                            </p>{/if}
                        </div>
                      </div></td
                    ></tr
                  >
                {/if}
              {/each}
            </tbody>
          </table>
        </div>
        {#if !view.total}<div class="empty-results">
            {@render icon('search', 26)}
            <h3>Товары не найдены</h3>
            <p>Попробуйте другой запрос или сбросьте фильтр.</p>
            <button
              class="secondary"
              onclick={() => {
                query = ''
                setFilter('all')
              }}>Сбросить фильтры</button
            >
          </div>{/if}
        <footer class="pagination">
          <span>{view.start}–{view.end} <span class="muted">из {view.total} товаров</span></span>
          <div>
            <button
              class="page-button previous"
              aria-label="Предыдущая страница"
              disabled={view.page === 1}
              onclick={() => {
                page = view.page - 1
                expanded = null
              }}>{@render icon('chevron', 14)}</button
            ><span>Страница <strong>{view.page}</strong> из {view.pages}</span><button
              class="page-button"
              aria-label="Следующая страница"
              disabled={view.page === view.pages}
              onclick={() => {
                page = view.page + 1
                expanded = null
              }}>{@render icon('chevron', 14)}</button
            >
          </div>
        </footer>
      </section>
      <p class="score-note">
        {@render icon('info', 14)}Оценка отражает сходство, а не гарантирует идентичность. Проверьте
        характеристики спорных пар.
      </p>
    {:else}
      <div class="empty-state">
        <div class="empty-illustration" aria-hidden="true">
          <div class="mini-catalog"><span>A</span><i></i><i></i><i></i></div>
          <div class="illustration-link">{@render icon('swap', 23)}</div>
          <div class="mini-catalog second"><span>B</span><i></i><i></i><i></i></div>
        </div>
        <h2>Два каталога. Один список соответствий.</h2>
        <p>
          Загрузите файлы и запустите сравнение. Модель найдёт похожие предложения, а проверка
          характеристик поможет выбрать одинаковые товары.
        </p>
        <div class="empty-benefits">
          <span>{@render icon('check', 13)}Проверка фасовки и состава</span><span
            >{@render icon('check', 13)}Ручное подтверждение</span
          ><span>{@render icon('check', 13)}Экспорт в CSV</span>
        </div>
      </div>
    {/if}
    <details class="help" bind:open={helpOpen}>
      <summary>Формат каталогов и работа модели</summary>
      <p>
        Обязательный столбец: <code>title</code> или «Название». Рекомендуются
        <code
          >id, brand, category, animal, flavor, weight_g, volume_ml, pack, size, color, variant,
          gtin, price</code
        >. Вместо английских заголовков можно использовать «Артикул», «Бренд», «Категория», «Вкус»,
        «Вес г», «Объем мл», «Количество», «Размер», «Цвет», «Вариант», «Штрихкод», «Цена».
      </p>
      <p>
        Вес и объём указываются для одной единицы товара; количество единиц — в <code>pack</code>.
        Например, шесть пакетиков по 85 г: <code>weight_g = 85, pack = 6</code>. В XLSX читается
        первый лист. Каталоги и решения сохраняются на этом компьютере.
      </p>
      <p>
        Каждому товару A подбирается товар B. Один товар B может соответствовать нескольким
        предложениям A. Учебный пример содержит вымышленные карточки и цены.
      </p>
      {#if report}
        <p>
          Обучена логистическая регрессия на текстовых и структурных признаках. В учебном корпусе {report.records}
          карточки, {report.canonicalProducts} товаров; семейства разделены до обучения. На отложенных
          {report.test.pairs} парах: precision {percent(report.test.precision)}, recall {percent(
            report.test.recall
          )}, F1 {percent(report.test.f1)}. Порог решения {percent(report.threshold)} выбран на валидации.
        </p>
        <p>
          Это результаты на синтетических данных. Для оценки на реальных маркетплейсах нужна
          отдельная размеченная выборка. Оценка модели не является гарантией идентичности.
        </p>
      {/if}
    </details>
    <div class="workspace-footer">
      <span>{@render icon('shield', 13)}Данные обрабатываются на этом компьютере</span><span
        >RomaAI · Зоотовары</span
      >
    </div>
  </div>
</section>

<style>
  .products-workspace {
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: #0d121c;
    color: #e7edf7;
    font-family: inherit;
    color-scheme: dark;
    --border: #283140;
    --muted: #8793a7;
  }
  .products-content {
    max-width: 1450px;
    margin: 0 auto;
    padding: 30px 32px 22px;
  }
  button,
  input,
  select {
    font: inherit;
  }
  button {
    cursor: pointer;
    transition:
      background 0.16s,
      border-color 0.16s,
      color 0.16s;
    flex-shrink: 0;
  }
  button:disabled {
    opacity: 0.42;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible,
  summary:focus-visible {
    outline: 2px solid #8aafff;
    outline-offset: 3px;
  }
  svg {
    flex-shrink: 0;
  }
  .page-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 20px;
    margin-bottom: 23px;
  }
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #aab8cf;
    font-size: 11px;
    line-height: 1.5;
  }
  .breadcrumb > svg {
    color: #7b9fe6;
  }
  .crumb-separator {
    color: #465265;
  }
  .breadcrumb > span:last-child {
    color: #78859a;
  }
  h1 {
    font-size: clamp(23px, 2.4vw, 30px);
    letter-spacing: -0.04em;
    font-weight: 650;
    line-height: 1.25;
    margin: 11px 0 7px;
  }
  .lead {
    font-size: 12px;
    line-height: 1.65;
    color: #8896ac;
  }
  .header-actions {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .local-badge {
    display: flex;
    align-items: center;
    gap: 7px;
    white-space: nowrap;
    font-size: 10px;
    padding: 7px 10px;
    border: 1px solid #303948;
    border-radius: 20px;
    color: #929db0;
    background: #141b27;
  }
  .local-badge > span {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #7f8a9e;
  }
  .local-badge.available {
    color: #9fc9b7;
    border-color: #264338;
    background: #15251f;
  }
  .local-badge.available > span {
    background: #75c5a1;
    box-shadow: 0 0 0 3px #75c5a111;
  }
  .icon-button {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    color: #a0aec3;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #171e2b;
  }
  .icon-button:hover {
    background: #263145;
    color: #dce7fa;
  }
  .help-toggle {
    border-radius: 50%;
    width: 28px;
    height: 28px;
    background: transparent;
  }
  .workflow {
    display: flex;
    align-items: center;
    gap: 16px;
    list-style: none;
    padding: 0;
    margin: 0 0 15px;
    font-size: 11px;
    color: #7f8da2;
  }
  .workflow li {
    display: flex;
    align-items: center;
    gap: 7px;
    white-space: nowrap;
  }
  .workflow li + li:before {
    content: '';
    width: 24px;
    height: 1px;
    margin-right: 4px;
    background: #303a4b;
  }
  .workflow li > span {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    font-size: 10px;
    color: #9daec9;
    border: 1px solid #354259;
    border-radius: 50%;
    background: #162033;
  }
  .workflow li.complete {
    color: #b4c3d9;
  }
  .workflow li.complete > span {
    background: #21352e;
    border-color: #355447;
    color: #86c9a9;
  }
  .catalog-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  .catalog-card {
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #151c28;
    padding: 15px 16px;
    min-width: 0;
  }
  .card-top {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
  }
  .catalog-avatar {
    display: grid;
    place-items: center;
    width: 33px;
    height: 33px;
    border-radius: 9px;
    color: #a5c1ff;
    background: #213656;
    border: 1px solid #304a73;
    font-size: 13px;
    font-weight: 650;
  }
  .catalog-avatar.second {
    background: #302b48;
    color: #c5b4ee;
    border-color: #453c64;
  }
  .catalog-heading {
    min-width: 0;
  }
  .catalog-heading h2 {
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
  }
  .catalog-heading p {
    font-size: 10px;
    color: #8591a5;
    line-height: 1.5;
    margin-top: 1px;
  }
  .item-count {
    margin-left: auto;
    white-space: nowrap;
    color: #a9b5c8;
    background: #202a39;
    border: 1px solid #2d394b;
    border-radius: 5px;
    font-size: 10px;
    padding: 3px 6px;
    font-variant-numeric: tabular-nums;
  }
  .catalog-file {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    color: #7c8a9e;
  }
  .catalog-file > div {
    flex: 1;
    min-width: 0;
  }
  .catalog-file p {
    font-size: 11px;
    line-height: 1.6;
    color: #c3cee0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .catalog-file > div > span {
    display: block;
    color: #758399;
    font-size: 9px;
    line-height: 1.6;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file-button {
    font-size: 10px;
    border: 1px solid #39465d;
    border-radius: 6px;
    padding: 6px 9px;
    color: #c0cee4;
    background: #1e2a3d;
  }
  .file-button:hover:enabled {
    background: #2b3c58;
    border-color: #526b90;
  }
  .import-warnings {
    font-size: 10px;
    color: #dbb87f;
    border-top: 1px solid #363229;
    margin-top: 12px;
    padding-top: 8px;
    line-height: 1.7;
  }
  .import-warnings summary {
    cursor: pointer;
  }
  .import-warnings p {
    margin-top: 5px;
    overflow-wrap: anywhere;
  }
  .file-input {
    display: none;
  }
  .action-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 15px 0 11px;
  }
  .primary,
  .secondary,
  .confirm-button,
  .reject-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border-radius: 7px;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 550;
    min-height: 34px;
    padding: 7px 12px;
  }
  .primary {
    color: white;
    background: #386ee2;
    border: 1px solid #5280df;
    box-shadow: 0 2px 6px #0002;
  }
  .primary:hover:enabled {
    background: #457fee;
  }
  .primary-arrow {
    margin-left: 8px;
    display: flex;
    color: #d7e4ff;
  }
  .secondary {
    color: #b3c0d5;
    background: #1b2433;
    border: 1px solid #344057;
  }
  .secondary:hover:enabled {
    background: #26344a;
    border-color: #4b5c78;
  }
  .demo-button {
    background: transparent;
  }
  .demo-button > svg {
    color: #8199c2;
  }
  .export-button {
    margin-left: auto;
    background: #202b3b;
  }
  .status-line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 23px;
    font-size: 10px;
    line-height: 1.6;
    color: #8796ac;
    margin-bottom: 19px;
    overflow-wrap: anywhere;
  }
  .status-line > svg {
    color: #7fb7a0;
  }
  .status-line.error {
    color: #e8a4ab;
    background: #3a23294a;
    border: 1px solid #744150;
    border-radius: 6px;
    padding: 8px 10px;
  }
  .status-line.error > svg {
    color: #e8a4ab;
  }
  .status-line > button {
    margin-left: auto;
    display: inline-flex;
    gap: 6px;
    align-items: center;
    color: #aac6ff;
    text-decoration: underline;
    font-size: 10px;
  }
  .spinner {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 2px solid #344864;
    border-top-color: #92b5ff;
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 11px;
    margin: 0 0 20px;
  }
  .stat-card {
    text-align: left;
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: #151c28;
    padding: 12px 14px;
    position: relative;
  }
  .stat-card:hover {
    background: #1b2535;
    border-color: #3b4c68;
  }
  .stat-card.active {
    background: #172338;
    border-color: #426396;
  }
  .stat-label {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    font-size: 10px;
    font-weight: 450;
    color: #aab7ca;
    white-space: nowrap;
  }
  .stat-symbol {
    color: #788ca9;
    display: flex;
  }
  .stat-card strong {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 27px;
    font-weight: 600;
    line-height: 1.6;
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
  }
  .stat-arrow {
    display: flex;
    color: #4f627d;
    opacity: 0;
    transform: rotate(-30deg);
  }
  .stat-card:hover .stat-arrow,
  .stat-card.active .stat-arrow {
    opacity: 1;
  }
  .stat-detail {
    color: #6e7d93;
    font-size: 9px;
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stat-card.match strong,
  .stat-card.match .stat-symbol {
    color: #7bc6a8;
  }
  .stat-card.review strong,
  .stat-card.review .stat-symbol {
    color: #dcbd7c;
  }
  .stat-card.unmatched strong {
    color: #a7b3c6;
  }
  .results {
    border: 1px solid var(--border);
    border-radius: 11px;
    background: #141c29;
  }
  .result-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 14px 16px;
    background: #161f2e;
    border-radius: 11px 11px 0 0;
    position: sticky;
    top: 0;
    z-index: 3;
    box-shadow: 0 1px var(--border);
  }
  .result-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .result-heading h2 {
    font-size: 12px;
    font-weight: 550;
    white-space: nowrap;
  }
  .result-count {
    font-size: 9px;
    padding: 2px 5px;
    background: #26344a;
    border: 1px solid #35445c;
    border-radius: 4px;
    color: #a3b8d7;
    font-variant-numeric: tabular-nums;
  }
  .result-controls {
    display: flex;
    gap: 8px;
    min-width: 0;
  }
  .search-box {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 210px;
    min-width: 80px;
    padding: 6px 8px;
    border: 1px solid #323e53;
    border-radius: 6px;
    background: #111925;
    color: #6b7b95;
  }
  .search-box input {
    font-size: 10px;
    width: 100%;
    min-width: 0;
    background: transparent;
    border: 0;
    color: #d1ddee;
    outline: none;
  }
  .search-box:focus-within {
    border-color: #6f99df;
    box-shadow: 0 0 0 2px #6f99df18;
  }
  .search-box input::placeholder {
    color: #6e7e97;
  }
  .search-box > button {
    display: flex;
    color: #8595ae;
  }
  .filter-box {
    display: flex;
    min-width: 0;
  }
  .filter-box select {
    width: 140px;
    padding: 6px 9px;
    font-size: 10px;
    background: #202c3e;
    border: 1px solid #35445c;
    border-radius: 6px;
    color: #b8c8df;
    cursor: pointer;
  }
  .table-scroll {
    overflow-x: auto;
    scrollbar-color: #3a4860 #151e2c;
  }
  .match-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    min-width: 710px;
  }
  .match-table thead {
    background: #192231;
  }
  .match-table th {
    text-align: left;
    font-size: 8px;
    font-weight: 550;
    letter-spacing: 0.065em;
    color: #7f91ae;
    padding: 10px 14px;
    border-bottom: 1px solid #2a3548;
  }
  .match-table th:first-child {
    width: 33%;
  }
  .match-table th:nth-child(2) {
    width: 33%;
  }
  .match-table th.score-col {
    width: 10%;
  }
  .match-table th.status-col {
    width: 18%;
  }
  .match-table th.expand-col {
    width: 6%;
    padding: 0;
  }
  .match-table td {
    border-bottom: 1px solid #242e3f;
    padding: 13px 14px;
    vertical-align: middle;
  }
  .match-table tbody > tr:not(.detail-row):hover {
    background: #1b273a55;
  }
  .match-table tr.selected {
    background: #1b2b4380;
  }
  .product-title,
  .right-title {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-align: left;
    font-size: 11px;
    font-weight: 450;
    line-height: 1.65;
    color: #c9d6e9;
  }
  .product-title {
    width: 100%;
  }
  .product-title:hover {
    color: #a3c4ff;
  }
  .right-title.muted {
    color: #77859a;
  }
  .product-meta {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 6px;
    font-size: 8px;
    line-height: 1.5;
    color: #6d7f9b;
  }
  .product-meta > span:first-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 65%;
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  }
  .product-meta > span + span {
    color: #9eafc8;
    white-space: nowrap;
  }
  .product-meta > span + span:before {
    content: '·';
    margin-right: 8px;
    color: #3e526e;
  }
  .no-match-note {
    display: block;
    margin-top: 5px;
    font-size: 9px;
    color: #566b8b;
  }
  .score-cell {
    font-size: 10px;
    font-weight: 550;
    color: #a9c1e9;
    font-variant-numeric: tabular-nums;
  }
  .score-track {
    height: 3px;
    max-width: 48px;
    margin-top: 6px;
    background: #2c3b53;
    border-radius: 2px;
    overflow: hidden;
  }
  .score-track > i {
    display: block;
    height: 100%;
    background: #759ee8;
    border-radius: 2px;
  }
  .decision {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-radius: 5px;
    border: 1px solid #38445a;
    background: #202c3d;
    color: #a2b1c8;
    font-size: 8px;
    font-weight: 450;
    white-space: nowrap;
  }
  .decision.match,
  .decision.accepted {
    color: #8accb0;
    background: #1b352e;
    border-color: #2b4d40;
  }
  .decision.review {
    color: #dec084;
    background: #342e22;
    border-color: #514633;
  }
  .decision.rejected {
    color: #dea2ad;
    background: #382731;
    border-color: #59404d;
  }
  .expand-cell {
    padding-left: 0 !important;
    padding-right: 10px !important;
  }
  .expand-button {
    width: 25px;
    height: 25px;
    border-color: transparent;
    background: transparent;
    color: #6c83a6;
  }
  .expand-button.expanded {
    transform: rotate(90deg);
    background: #263b58;
    color: #a3c6fd;
  }
  .match-table .detail-row > td {
    padding: 0;
    background: #101925;
    border-top: 1px solid #344969;
  }
  .pair-details {
    display: grid;
    grid-template-columns: 1fr 1.05fr;
    gap: 28px;
    padding: 20px 24px;
  }
  .detail-eyebrow {
    font-size: 8px;
    color: #6e88ae;
    letter-spacing: 0.1em;
    margin-bottom: 6px;
  }
  .pair-details h3 {
    font-size: 12px;
    font-weight: 550;
    color: #cbd9ed;
    margin-bottom: 12px;
  }
  .reasons-panel ul {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .reasons-panel li {
    display: flex;
    gap: 7px;
    align-items: flex-start;
    color: #aa9d83;
    font-size: 10px;
    line-height: 1.7;
    padding: 3px 0;
  }
  .reasons-panel li > svg {
    margin-top: 2px;
    color: #b29c71;
  }
  .reasons-panel li.positive {
    color: #97b9ac;
  }
  .reasons-panel li.positive > svg {
    color: #6db38f;
  }
  .decision-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 15px;
  }
  .confirm-button {
    min-height: 29px;
    font-size: 10px;
    background: #294a3d;
    border: 1px solid #3c6a55;
    color: #b4dfca;
    padding: 6px 9px;
  }
  .confirm-button:hover:enabled {
    background: #365e4e;
  }
  .reject-button {
    min-height: 29px;
    font-size: 10px;
    color: #c2a4ad;
    border: 1px solid #4e3c4a;
    background: transparent;
    padding: 6px 9px;
  }
  .reject-button:hover:enabled {
    background: #362632;
  }
  .candidate-hint {
    font-size: 10px;
    line-height: 1.6;
    color: #7388a8;
    margin-top: -3px;
    margin-bottom: 10px;
  }
  .candidate-list {
    display: grid;
    gap: 5px;
  }
  .candidate {
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    width: 100%;
    border: 1px solid #2c3c53;
    border-radius: 6px;
    padding: 8px;
    background: #182436;
  }
  .candidate:hover:enabled {
    border-color: #5a7eb4;
    background: #1e304b;
  }
  .candidate.current {
    background: #21314b;
    border-color: #45618b;
  }
  .candidate:disabled {
    opacity: 1;
  }
  .candidate-indicator {
    width: 15px;
    height: 15px;
    border-radius: 50%;
    border: 1px solid #4d6588;
    display: grid;
    place-items: center;
    color: #c0d7ff;
    flex-shrink: 0;
  }
  .candidate.current .candidate-indicator {
    background: #42659c;
    border-color: #5c80b8;
  }
  .candidate-copy {
    min-width: 0;
    flex: 1;
  }
  .candidate-copy > span {
    font-size: 9px;
    line-height: 1.55;
    color: #b8c9e2;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .candidate-copy small {
    display: block;
    font-size: 8px;
    color: #6e8bb7;
    margin-top: 3px;
  }
  .candidate > strong {
    font-size: 9px;
    font-weight: 500;
    color: #9fbde9;
    font-variant-numeric: tabular-nums;
  }
  .pagination {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 16px;
    font-size: 10px;
    color: #a5b6d0;
    background: #161f2d;
    border-radius: 0 0 11px 11px;
  }
  .pagination > div {
    display: flex;
    gap: 10px;
    align-items: center;
    color: #7c90af;
    font-size: 9px;
  }
  .pagination strong {
    font-weight: 550;
    color: #c3d5ed;
  }
  .page-button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    background: #202e43;
    border: 1px solid #354961;
    border-radius: 5px;
    color: #a2badf;
  }
  .page-button:hover:enabled {
    background: #304768;
  }
  .page-button.previous > svg {
    transform: rotate(180deg);
  }
  .muted {
    color: #71829c;
  }
  .score-note {
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: #667d9e;
    font-size: 9px;
    line-height: 1.6;
    padding: 11px 2px 0;
  }
  .score-note > svg {
    margin-top: 1px;
    flex-shrink: 0;
  }
  .empty-state {
    text-align: center;
    border: 1px solid #293345;
    border-radius: 11px;
    padding: 28px 20px 27px;
    background: radial-gradient(ellipse at 50% 10%, #23344b55, transparent 65%), #121a27;
  }
  .empty-state h2 {
    font-size: 16px;
    font-weight: 550;
    letter-spacing: -0.025em;
    color: #c7d7ee;
    margin: 15px 0 9px;
  }
  .empty-state > p {
    max-width: 430px;
    margin: 0 auto;
    font-size: 11px;
    line-height: 1.85;
    color: #7f91ad;
  }
  .empty-illustration {
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
  }
  .mini-catalog {
    position: relative;
    border: 1px solid #3b506f;
    background: #1b2a41;
    border-radius: 8px;
    width: 85px;
    height: 71px;
    padding: 11px;
    transform: rotate(-6deg);
    box-shadow: 0 6px 14px #0002;
  }
  .mini-catalog > span {
    display: flex;
    font-size: 9px;
    color: #a6c5f3;
    margin-bottom: 6px;
  }
  .mini-catalog > i {
    display: block;
    height: 3px;
    border-radius: 3px;
    background: #384f70;
    margin-top: 5px;
    width: 50px;
  }
  .mini-catalog > i:last-child {
    width: 35px;
  }
  .mini-catalog.second {
    transform: rotate(6deg);
    background: #26273c;
    border-color: #494663;
  }
  .mini-catalog.second > span {
    color: #b6afd4;
  }
  .mini-catalog.second > i {
    background: #44455d;
  }
  .illustration-link {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: #223957;
    color: #a4c4ef;
    border: 1px solid #426086;
    display: grid;
    place-items: center;
    z-index: 1;
    margin: 0 -4px;
  }
  .empty-benefits {
    display: flex;
    justify-content: center;
    gap: 19px;
    margin-top: 21px;
    font-size: 9px;
    color: #7389a8;
  }
  .empty-benefits > span {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .empty-benefits svg {
    color: #658db4;
  }
  .empty-results {
    text-align: center;
    padding: 35px 20px;
    color: #6884ad;
  }
  .empty-results > svg {
    margin: 0 auto 10px;
  }
  .empty-results h3 {
    font-size: 13px;
    color: #afc3df;
    margin: 8px 0;
  }
  .empty-results p {
    font-size: 11px;
    color: #7b91b0;
    margin-bottom: 14px;
  }
  .help {
    margin-top: 19px;
    border: 1px solid #263143;
    border-radius: 8px;
    background: #111a27;
    color: #879cba;
    font-size: 10px;
  }
  .help > summary {
    cursor: pointer;
    padding: 11px 13px;
  }
  .help p {
    line-height: 1.85;
    color: #8298b9;
    margin: 8px 16px 13px;
    overflow-wrap: anywhere;
  }
  .help code {
    font-size: 10px;
    color: #a0bde5;
  }
  .workspace-footer {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 8px;
    color: #536781;
    padding-top: 17px;
  }
  .workspace-footer > span:first-child {
    display: flex;
    gap: 5px;
    align-items: center;
  }
  @media (min-width: 1500px) {
    .products-content {
      padding-top: 37px;
    }
    .catalog-card {
      padding: 18px 20px;
    }
    .catalog-file p {
      font-size: 12px;
    }
    .match-table td {
      padding-top: 15px;
      padding-bottom: 15px;
    }
    .product-title,
    .right-title {
      font-size: 12px;
    }
    .product-meta,
    .decision {
      font-size: 9px;
    }
    .score-cell {
      font-size: 11px;
    }
    .result-heading h2 {
      font-size: 13px;
    }
  }
  @media (max-width: 1150px) {
    .products-content {
      padding: 24px 21px 20px;
    }
    .page-header {
      gap: 12px;
    }
    .header-actions {
      flex-direction: column;
      align-items: flex-end;
      gap: 7px;
    }
    .help-toggle {
      display: none;
    }
    .lead {
      font-size: 11px;
    }
    .catalog-card {
      padding: 13px 12px;
    }
    .catalog-file {
      flex-wrap: wrap;
    }
    .catalog-file > div {
      min-width: 120px;
    }
    .catalog-file .file-button {
      margin-left: 26px;
      margin-top: 2px;
    }
    .card-top {
      gap: 8px;
      margin-bottom: 10px;
    }
    .item-count {
      font-size: 9px;
    }
    .stat-card {
      padding: 11px;
    }
    .stat-label {
      font-size: 9px;
    }
    .stat-detail {
      font-size: 8px;
    }
    .stat-symbol {
      display: none;
    }
    .result-toolbar {
      flex-wrap: wrap;
      gap: 12px;
    }
    .result-controls {
      flex: 1;
      justify-content: flex-end;
    }
    .search-box {
      flex: 1;
      max-width: 240px;
      min-width: 115px;
    }
    .filter-box select {
      width: 130px;
    }
    .workflow {
      font-size: 10px;
      gap: 9px;
    }
    .workflow li + li:before {
      width: 13px;
      margin-right: 0;
    }
  }
  @media (max-width: 750px) {
    .products-content {
      padding: 21px 17px 18px;
    }
    .page-header {
      align-items: flex-start;
    }
    .breadcrumb {
      font-size: 10px;
    }
    .breadcrumb > span:last-child,
    .crumb-separator {
      display: none;
    }
    h1 {
      font-size: 23px;
    }
    .lead {
      max-width: 340px;
    }
    .local-badge {
      font-size: 9px;
      padding: 6px 8px;
    }
    .catalog-heading p {
      font-size: 9px;
    }
    .catalog-avatar {
      width: 27px;
      height: 29px;
    }
    .catalog-heading h2 {
      font-size: 11px;
    }
    .catalog-file > svg {
      display: none;
    }
    .catalog-file > div {
      min-width: 100%;
      margin-bottom: 4px;
    }
    .catalog-file .file-button {
      margin: 0;
    }
    .item-count {
      padding: 3px 4px;
      font-size: 8px;
    }
    .workflow {
      justify-content: space-between;
      gap: 5px;
    }
    .workflow li {
      gap: 5px;
      font-size: 9px;
    }
    .workflow li + li:before {
      display: none;
    }
    .stats {
      gap: 7px;
      margin-bottom: 15px;
    }
    .stat-card {
      padding: 10px 9px;
    }
    .stat-card strong {
      font-size: 24px;
    }
    .stat-label,
    .stat-detail {
      font-size: 8px;
    }
    .result-toolbar {
      padding: 12px;
    }
    .result-controls {
      width: 100%;
      flex-basis: 100%;
    }
    .search-box {
      max-width: none;
    }
    .pair-details {
      gap: 18px;
      padding: 17px;
    }
    .empty-benefits {
      gap: 10px;
      font-size: 8px;
    }
    .action-row {
      gap: 7px;
    }
    .primary,
    .secondary {
      padding: 7px 10px;
      font-size: 10px;
    }
    .primary-arrow {
      display: none;
    }
    .workspace-footer > span:last-child {
      display: none;
    }
  }
  @media (max-width: 490px) {
    .page-header {
      display: block;
    }
    .header-actions {
      align-items: flex-start;
      margin-top: 10px;
    }
    .catalog-grid {
      grid-template-columns: 1fr;
      gap: 10px;
    }
    .catalog-file {
      flex-wrap: nowrap;
    }
    .catalog-file > div {
      min-width: 0;
    }
    .catalog-file .file-button {
      margin-left: 4px;
    }
    .catalog-file > svg {
      display: block;
    }
    .catalog-heading p {
      font-size: 10px;
    }
    .item-count {
      font-size: 9px;
    }
    .stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .stat-label {
      font-size: 10px;
    }
    .stat-detail {
      font-size: 9px;
    }
    .workflow li {
      font-size: 8px;
    }
    .workflow li > span {
      width: 17px;
      height: 17px;
    }
    .action-row {
      flex-wrap: wrap;
    }
    .export-button {
      margin-left: 0;
    }
    .empty-benefits {
      flex-direction: column;
      align-items: center;
    }
    .empty-state h2 {
      font-size: 14px;
    }
    .pair-details {
      grid-template-columns: 1fr;
    }
    .pagination {
      font-size: 9px;
      padding: 11px;
    }
    .pagination > div {
      gap: 5px;
      font-size: 8px;
    }
  }
  .match-table {
    min-width: 600px;
  }
  .catalog-heading h2,
  .result-heading h2 {
    font-size: 14px;
  }
  .catalog-heading p,
  .catalog-file > div > span,
  .stat-label,
  .local-badge {
    font-size: 11px;
  }
  .catalog-file p,
  .primary,
  .secondary,
  .file-button {
    font-size: 12px;
  }
  .lead {
    font-size: 13px;
  }
  .workflow {
    font-size: 12px;
  }
  .stat-card strong {
    font-size: 30px;
  }
  .stat-detail,
  .status-line,
  .pagination {
    font-size: 11px;
  }
  .stat-symbol {
    display: flex;
  }
  .product-title,
  .right-title {
    font-size: 13px;
  }
  .product-meta {
    font-size: 10px;
  }
  .score-cell {
    font-size: 12px;
  }
  .decision {
    font-size: 10px;
  }
  .match-table th {
    font-size: 10px;
    letter-spacing: 0.025em;
  }
  .match-table td,
  .match-table th {
    padding-left: 12px;
    padding-right: 12px;
  }
  .search-box input,
  .filter-box select {
    font-size: 12px;
  }
  .search-box {
    padding: 7px 9px;
  }
  .filter-box select {
    width: 160px;
  }
  .score-note,
  .help,
  .help code,
  .workspace-footer,
  .import-warnings {
    font-size: 11px;
  }
  .candidate-hint,
  .candidate-copy > span,
  .reasons-panel li {
    font-size: 12px;
  }
  .candidate-copy small,
  .candidate > strong {
    font-size: 10px;
  }
  .pair-details h3 {
    font-size: 14px;
  }
  .confirm-button,
  .reject-button {
    font-size: 12px;
  }
  .detail-eyebrow {
    font-size: 10px;
  }
  .full-pair {
    grid-column: 1/-1;
    display: grid;
    grid-template-columns: 1fr 1.05fr;
    gap: 28px;
    border-bottom: 1px solid #2a3c55;
    padding-bottom: 15px;
  }
  .full-pair span {
    font-size: 10px;
    color: #7794bb;
  }
  .full-pair p {
    font-size: 13px;
    line-height: 1.75;
    color: #c3d6f1;
    margin-top: 5px;
    overflow-wrap: anywhere;
  }
  .empty-state h2 {
    font-size: 20px;
  }
  .empty-state > p {
    font-size: 13px;
    max-width: 510px;
  }
  .empty-benefits {
    font-size: 11px;
  }
  @media (max-width: 1150px) {
    .stat-symbol {
      display: none;
    }
    .stat-label {
      font-size: 11px;
    }
    .stat-detail {
      font-size: 9px;
    }
    .catalog-heading h2 {
      font-size: 12px;
    }
    .catalog-file > div > span {
      font-size: 10px;
    }
    .match-table th {
      font-size: 9px;
    }
    .product-title,
    .right-title {
      font-size: 12px;
    }
    .product-meta,
    .decision {
      font-size: 9px;
    }
    .score-cell {
      font-size: 11px;
    }
    .match-table th,
    .match-table td {
      padding-left: 10px;
      padding-right: 10px;
    }
    .lead {
      font-size: 12px;
    }
    .workflow {
      font-size: 11px;
    }
  }
  @media (max-width: 750px) {
    .stat-label {
      font-size: 10px;
    }
    .stat-detail {
      font-size: 9px;
    }
    .workflow {
      font-size: 10px;
    }
    .local-badge {
      font-size: 10px;
    }
    .catalog-heading p {
      font-size: 10px;
    }
    .item-count {
      font-size: 9px;
    }
    .catalog-file .file-button {
      font-size: 11px;
    }
    .primary,
    .secondary {
      font-size: 11px;
    }
    .full-pair {
      gap: 18px;
    }
    .result-controls {
      flex-wrap: wrap;
    }
    .search-box {
      min-width: 120px;
    }
    .filter-box select {
      width: 145px;
    }
  }
  @media (max-width: 490px) {
    .full-pair {
      grid-template-columns: 1fr;
    }
    .stat-label {
      font-size: 11px;
    }
    .stat-detail {
      font-size: 10px;
    }
    .empty-benefits {
      font-size: 11px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    button {
      transition: none;
    }
    .spinner {
      animation: none;
    }
  }
</style>
