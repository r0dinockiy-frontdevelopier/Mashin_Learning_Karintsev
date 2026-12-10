# Synthetic Ozon and Wildberries data implementation plan

**Goal:** Supply importable synthetic pet-product catalogs and an independent experiment for the coursework.

**Architecture:** Keep the existing matching model and UI. Generate two UTF-8 BOM, semicolon CSV files using the supported import schema; store canonical identity and expected matches in a separate JSON sidecar. Evaluate the saved model through the production importer and matcher. Extend chapter 5 of the existing coursework and retain its template.

**Tech stack:** Existing Python/scikit-learn matching environment; bundled document Python; Word for pagination and rendering.

**Constraints:** All cards, prices and identifiers are artificial. Marketplace names denote the educational scenario, not an actual export format. No scraping, training on the new benchmark, model tuning, credentials or fake product links. Work in the current folder and preserve existing changes.

## Tasks

- [x] Add independent data-integrity tests: deterministic generation, truth cardinality, no overlapping training brands/identities, valid optional GTIN, successful production CSV import, no conflicting known attributes in genuine pairs.
- [x] Generate 240 Ozon-style and 256 WB-style offers: 192 shared identities, 48 identities only on each side, 16 extra WB seller offers. Vary wording, units, missing fields and identity-critical attributes. Use opaque independent offer IDs.
- [x] Evaluate automatic precision, correct automatic recall, coverage, review, true absence, candidate recall and hard-pair classification using the unchanged saved model. Save per-row results, metrics, hashes and usage instructions.
- [x] Test real worker import, match and export on the generated files. Package the data and reports in a ZIP for the user.
- [x] Add measured results and generation protocol to the coursework, refresh its file register, build, refresh fields and visually verify the delivered DOCX.

## Review focus

Truth remains outside classifier inputs; different packaging/flavor/variant is a different product; duplicate seller offers permit multiple valid right IDs; no-match counts are not mixed with positive recall; synthetic results are not described as real-marketplace performance.
