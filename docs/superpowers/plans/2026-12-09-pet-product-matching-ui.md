# Products workspace refresh

**Goal:** Prepare only the «Зоотовары» screen for the demonstration. The user chose the dark working-screen proposal on 09.12.2026.

**Design:** Graphite surfaces, restrained blue accents, legible typography and status colors. Compact two-catalog inputs and workflow above the results; summary cards filter corresponding decisions. Results use a native table with twenty rows per page, prices, model scores and decision labels. A row disclosure reveals reasons, alternative candidates and manual confirmation/rejection. Keep warnings and the synthetic-data/model-score explanation. Narrow views scroll the table within its panel.

**Scope:** Preserve the application shell, other tabs, model, thresholds, IPC interfaces and stored session format. Preserve the existing small demo and native CSV export. Use existing Svelte/CSS; add no dependencies. Work in the current folder.

**Alternatives:** The user preferred a dark screen to a light working screen; both use the same compact data-oriented layout. A larger all-application redesign was excluded by the user's scope choice.

## Steps

- [x] Pin grouped decision filtering, search and pagination behavior with pure-function tests.
- [x] Add a small typed results-view helper and redesign RomaProductsWorkspace.svelte. Keep all existing import, matching, decision, persistence and export calls.
- [x] Run type checks, the full existing Node suite, and production build. Check the real app with the small demo and the independent Ozon/WB catalogs, including alternatives and a saved manual decision.
- [x] Review the desktop and narrow layouts, capture the final screen, and report the observed result.

## Verification focus

Accepted pairs are included in the matches count/filter; rejected pairs are included in the no-match count/filter. Search and filter reset pagination; page numbers clamp after decisions change the filtered count. Expanding one pair does not obscure other rows. A chosen alternative remains reviewable until confirmed. Busy and unavailable states disable actions, and imports/session state remain local.
