# Tasks: Add fuzzy matching mode to `@floatboat/nexus-plugin-search`

## 1. Implementation

- [x] 1.1 Add `packages/plugin-search/src/fuzzy.ts` with the pure, dependency-free
  matcher: `fuzzyMatch(query, text, opts?)`, `findFuzzyMatches(doc, query, opts?)`,
  `replaceAllFuzzyMatches(doc, query, replacement, opts?)`, the exported scoring
  constants (`BASE_HIT`, `BONUS_CONSECUTIVE`, `BONUS_BOUNDARY`, `BONUS_FIRST_CHAR`,
  `GAP_PENALTY`), and the `FuzzyOptions` / `FuzzyMatch` types. No DOM / CodeMirror
  imports. (Covers R1, R2, R3, R11.)

- [x] 1.2 Extend `packages/plugin-search/src/index.ts`: add `fuzzy?: boolean` to
  `SearchOptions`; in `findSearchMatches` and `replaceAllMatches`, delegate to the
  fuzzy module when `fuzzy` is truthy and `regexp` is falsy (fuzzy priority over
  `regexp`/`wholeWord` per design Decision B; byte-identical behaviour when
  `fuzzy` is unset). (Covers R4.)

- [x] 1.3 Add `fuzzy: string` to `SearchPluginLabels` and `DEFAULT_LABELS` (key
  `fuzzy`, default `"Fuzzy"`), resolved via the existing `resolveLabel`/`resolveLabels`
  helpers; render the Fuzzy checkbox in `NexusSearchPanel` and wire mutual
  exclusion so enabling Fuzzy ignores `regexp` and `wholeWord`. (Covers R5.)

- [x] 1.4 Add the `setFuzzyQuery` `StateEffect` and `fuzzyQueryField` `StateField`
  (`{ enabled, query, caseSensitive }`); update panel `commit()` to dispatch
  `setFuzzyQuery` and build an empty-`search` `SearchQuery` when Fuzzy is on.
  Implement `FuzzySearchHighlighter` (ViewPlugin) reusing `getCssHighlightSupport()`
  and the `TableSearchHighlighter` registry/`::highlight` style pattern, with
  graceful degradation when CSS highlights are unsupported. (Covers R6.)

- [x] 1.5 Implement fuzzy-aware navigation: Next/Previous compute the next/previous
  `findFuzzyMatches` hit relative to `view.state.selection.main.head`, dispatch
  `EditorSelection.range` + `EditorView.scrollIntoView`, and wrap at boundaries.
  Wire "Select all" to multi-range selection over all fuzzy matches (P1 fallback to
  CM6 `selectMatches` if multi-selection is fragile). (Covers R7, R8.)

- [x] 1.6 Accessibility pass (P1): ensure the Fuzzy toggle has a correct
  `aria-label`/`role`, and the panel announces match count + current index
  (e.g. `"3 of 12"`) via its existing status channel. (Covers R9.)

- [x] 1.7 Tests: add `packages/plugin-search/test/fuzzy.test.ts` (hit/no-hit, case,
  `positions`, score ordering, `replaceAllFuzzyMatches`, empty query, non-overlap)
  and extend `packages/plugin-search/test/plugin-search.test.ts` to toggle Fuzzy in
  the panel, assert Next/Previous jump to the next/prev fuzzy hit, assert fuzzy hits
  appear as CSS `::highlight` ranges (reuse `installCssHighlightMock`), and assert
  non-fuzzy behaviour is unchanged. (Verifies R1–R9.)

- [x] 1.8 Documentation: create `packages/plugin-search/README.md` documenting the
  `fuzzy` option and the exported fuzzy functions; update `docs/ROADMAP.md` line 17
  (`planned` → `done`, "Needs OpenSpec" `No` → `Yes`); create
  `packages/plugin-search/CHANGELOG.md` with an entry. (Covers R11 docs.)

- [x] 1.9 Run `pnpm --filter @floatboat/nexus-plugin-search test` and ensure the
  full suite is green (existing + new fuzzy tests).
