# PR: feat(search): add fuzzy matching mode

> Copy everything below the line into the GitHub PR description.

---

## What changed

Adds a dependency-free fuzzy matching mode to `@floatboat/nexus-plugin-search`
(roadmap #17).

- New pure module `src/fuzzy.ts`: `fuzzyMatch`, `findFuzzyMatches`,
  `replaceAllFuzzyMatches` — a fzf-style subsequence scorer using fixed,
  exported scoring constants (no new runtime deps, no DOM/CodeMirror imports).
- `SearchOptions.fuzzy`: `findSearchMatches` / `replaceAllMatches` delegate to
  the fuzzy module when `fuzzy` is set and `regexp` is not. Fuzzy is mutually
  exclusive with regexp/whole-word (fuzzy priority) and defaults to off, so
  existing behaviour is byte-for-byte identical.
- Search panel **Fuzzy** toggle (i18n key `fuzzy`, overridable label) that
  disables regexp/whole-word.
- Fuzzy hits highlighted via CSS `::highlight`, reusing the existing
  `getCssHighlightSupport()` / `TableSearchHighlighter` registry + style pattern.
- Fuzzy-aware Next/Previous navigation (document order, wraps at boundaries) and
  Select-all multi-range selection.
- `fuzzyMatch` gains a `bestMatch` option: a small dynamic program returns the
  globally highest-scoring subsequence alignment (instead of the default leftmost
  match) for ranking candidates such as a command palette. Default off — no
  change to the deterministic document-order navigation used in the panel.
- Fuzzy match results are memoized in the editor state by `(document, query,
  case-sensitivity)`, so arrow-key navigation and selection changes no longer
  recompute the whole document on every keystroke. The cache invalidates on edit.
- Engineering hygiene: adds ESLint (flat config, `no-explicit-any` enforced as an
  error) and Prettier configs plus `lint` / `format` / `typecheck` scripts to the
  package. The linter immediately caught and removed two dead-code sites (an unused
  `openSearchPanel` import and an unused test helper), then Prettier formatted the
  sources. Aligns with the product-strategy report's N7 guardrail.

## Motivation

Note writers want to find symbols like `commandPalette` by typing `cplt`
without exact spelling. This delivers the requested capability with zero new
supply-chain surface and deterministic, testable scoring.

## Testing

- `packages/plugin-search/test/fuzzy.test.ts`: 21 unit tests (hit/no-hit, case
  sensitivity, positions, score ordering, boundaries, non-overlap, replace,
  bestMatch).
- `packages/plugin-search/test/plugin-search.test.ts`: panel integration tests
  (toggle, mutual exclusion, CSS ::highlight registration, navigation wrap,
  select-all, non-fuzzy unchanged).
- Full suite: 61 passed. `pnpm -r exec tsc --noEmit` green; `tsup` build green.

## OpenSpec

This capability follows the project's OpenSpec workflow:
`openspec/archive/add-search-fuzzy/` (proposal / design / tasks / spec).
(Right after this PR is cut, the change was archived locally — the full
proposal/design/spec are still part of this PR's diff.)
R10 (configurable scoring weights) is intentionally deferred — scoring uses
fixed constants for determinism.

## AI assistance disclosure (GOVERNANCE §6.2)

This change was developed with AI assistance. The implementation was reviewed
line-by-line, debugged, and verified by the submitter, who is responsible for
the code and submits it as their own work.
