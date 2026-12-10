# Pet Product Matching Implementation Plan

> Execute inline in the current checkout as requested by the user. Preserve existing changes.

**Goal:** Add working local pet product matching to RomaAI and deliver a Russian coursework using the supplied DOCX template.

**Architecture:** A dedicated Svelte workspace imports two CSV/XLSX catalogs through a bounded Electron IPC worker. A lightweight Python model combines learned text similarity with structured product attributes. Train and evaluate on explicitly synthetic, reproducible labeled data; never describe it as marketplace measurements.

**Tech stack:** Electron, Svelte 5, TypeScript, Python, scikit-learn, openpyxl, OOXML and Word rendering.

**Spec:** User request in this chat; topic is identical pet products across marketplaces. User confirmed no real exports and chose an educational example. Local processing, normal desktop startup, no API keys.

## Global constraints
- Preserve supplied DOCX and all existing dirty files.
- Keep a separate final coursework DOCX, source code, sample catalogs, training and evaluation commands.
- Identical means same brand, variant, unit size and pack count. Similar products and different packages are not identical.
- IDs are local to each catalog. Match by valid GTIN only after checking attribute conflicts.
- Unknown/missing attributes and close competing candidates require review.
- Limit imports to 2000 rows and 8 MB per catalog, candidate generation to top 15; no unbounded pair enumeration in UI.
- No subagents because the user's earlier model restriction cannot be satisfied by the available agent models.

## Review focus
- Ambiguous weights, packs, flavor, species, barcode conflicts and duplicate IDs.
- CSV delimiters, BOM/CP1251 and quoted multiline cells; XLSX cached data and file limits.
- Data leakage: split canonical product IDs before building pair datasets and fitting TF-IDF.
- UI empty/error/loading states, download safety, persistence when navigating tabs.
- Model scores are not calibrated guarantees; report class balance, confusion matrices and baseline.

## Tasks
- [x] 1. Distill supplied DOCX: read all content, record geometry/styles, render with Word if bundled LibreOffice is unavailable. Preserve original hash.
- [x] 2. Add failing behavioral tests for import, size/pack conflicts, scoring, ambiguity, export and split independence. Observe failures.
- [x] 3. Implement reproducible sample data generator, training/evaluation, JSON model, bounded matching worker. Verify tests and measured held-out metrics.
- [x] 4. Integrate native IPC and Svelte matching screen with import, demo, filters, explanations, review decisions, CSV export and persisted state. Build and run all project checks.
- [x] 5. Exercise real desktop UI including restart and both import formats. Capture screenshots and actual results.
- [x] 6. Write coursework: task, theory, data, algorithm, architecture, development process, measured evaluation, limitations, conclusion, verified sources and appendices. Reuse original formatting.
- [x] 7. Render and inspect every final page, verify contents and template fidelity, deliver final DOCX and short usage instructions.

## Progress and rulings
- Initial inspection: existing app has Chat/Voice/Foto/Video/Settings. Existing Python includes scikit-learn 1.9.1 and openpyxl 3.1.5.
- Bundled document runtime has no LibreOffice on Windows. Packaged renderer fails at executable discovery. Use installed Word COM for PDF export and bundled Python for page rasterization and visual QA.
- Training and matching run on CPU to avoid competing with existing voice/video models for the RTX 3050.
- Final verification: 13 Python tests pass, 84 Node tests pass, typecheck and production build pass. Existing Vite accessibility warnings remain in unrelated legacy components.
- Classification on held-out synthetic families: 324 pairs, TP 72, FP 8, FN 0, TN 244; precision 0.90, recall 1.00, F1 0.9474. Threshold 0.84 chosen on validation.
- Full held-out catalog experiment: 24 × 24, 22 correct automatic matches, 2 review, correct top candidates 24/24.
- Real Electron CDP smoke check: demo 13 × 12 -> 9 match / 2 review / 2 unmatched; CSV and XLSX file-input changes work; manual decision persists across navigation and renderer reload; fresh app launch restores session.
- The native export dialog opened correctly; unattended dialog typing could not be completed through the desktop automation tool. CSV contents/escaping and transport are covered by tests. Do not claim a successful automated native Save click.
- Bulk capacity check: 2000 × 2000, returned 2000 result rows in 2.98 s of core inference. This measures execution, not matching quality.
- Final DOCX: 24 pages. All pages visually inspected. Actual delivered DOCX exported in Word; all 24 rendered pages pixel-identical to the inspected field-refreshed version. Existing template parts except the four documented editable parts are byte-identical; reference SHA-256 unchanged.
- Review performed inline because the user's earlier GPT 5.6-only agent restriction cannot be met. Reviewed split leakage, score interpretation, attributes/pack conflicts, input limits, formula injection, local-only processing, worker timeouts, packaging and persistence. Known limitation: candidate recall and dictionary coverage on real catalogs need independent evaluation; the synthetic metrics are not production guarantees.
