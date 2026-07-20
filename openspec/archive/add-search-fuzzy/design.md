# Design: Fuzzy matching mode for `@floatboat/nexus-plugin-search`

## Context

`@floatboat/nexus-plugin-search` today exposes exactly three matching modes in
`packages/plugin-search/src/index.ts`: literal, whole-word, and regexp
(`SearchOptions`, `buildSearchPattern`, `findSearchMatches`,
`replaceAllMatches`). All three require the user to type the target (near-)
verbatim, which fails the two highest-value surfaces in a headless Markdown
editor: a **command palette** (e.g. `cmdplt` → `commandPalette`) and **tolerant
symbol/file lookup** when spelling or casing is uncertain. Roadmap item **#17
(Fuzzy search)** calls this out and notes it "needs [a] backtracking matcher".

This change adds an **opt-in fuzzy / subsequence** matching mode to the same
package — a small, dependency-free, fzf-style primitive. It is strictly additive:
every existing public function, signature, and default behaviour is preserved,
so the risk to current API consumers is zero. The matcher is also exported so
host applications can reuse it for their own command palettes (roadmap spirit,
no standalone palette UI is built here — see Non-Goals).

This is a **NEW capability** (`search`). `openspec/specs/search/` does not yet
exist, confirming the capability is net-new rather than a modification of an
existing spec.

## Goals

- Provide a deterministic, pure-function subsequence matcher (`fuzzyMatch`,
  `findFuzzyMatches`, `replaceAllFuzzyMatches`) with no DOM / CodeMirror
  coupling, fully unit-testable.
- Integrate fuzzy matching behind `SearchOptions.fuzzy` so existing callers are
  byte-for-byte unchanged unless they opt in.
- Expose a `Fuzzy` toggle in the existing search panel, reusing the panel's
  i18n/label system.
- Highlight fuzzy hits and navigate them with Next/Previous, reusing the
  existing CSS `::highlight` registry/style pattern (no new highlight mechanism).
- Keep `plugin-search` at **zero new runtime dependencies** (GOVERNANCE §6.3).

## Non-Goals

- **Replacing core search.** Fuzzy is opt-in via `fuzzy: true`; literal /
  whole-word / regexp paths and `EditorAPI` search behaviour are untouched.
- **Locale-aware segmentation** (`Intl.Segmenter`). Matching is
  character/boundary based; no language model or tokenisation.
- **Real-time-collaboration highlight sync.** Fuzzy highlight is local to the
  current view (roadmap #18 is separate).
- **Edit-distance / Levenshtein ranking.** We use subsequence scoring (fzf-style),
  not fuzzy-edit-distance; transpositions are not scored as matches.
- **A standalone command-palette UI.** Only the matching engine is provided;
  hosts build the palette on top.

## Decisions

### Decision A — Fuzzy matching algorithm (pure functions, zero dependency)

**New module** `packages/plugin-search/src/fuzzy.ts` (the only new source file,
no third-party imports). Exports:

```ts
export interface FuzzyOptions {
  /** When false (default), matching is case-insensitive. */
  caseSensitive?: boolean;
}

export interface FuzzyMatch {
  score: number;
  from: number;      // inclusive start of the matched span in `text`
  to: number;        // exclusive end of the matched span in `text`
  text: string;      // text.slice(from, to)
  positions: number[]; // matched char offsets inside [from, to)
}

export function fuzzyMatch(
  query: string,
  text: string,
  opts?: FuzzyOptions
): FuzzyMatch | null;

export function findFuzzyMatches(
  doc: string,
  query: string,
  opts?: FuzzyOptions
): SearchMatch[]; // reuses existing SearchMatch { from, to, text }

export function replaceAllFuzzyMatches(
  doc: string,
  query: string,
  replacement: string,
  opts?: FuzzyOptions
): string;
```

**Matching semantics — subsequence.** `fuzzyMatch(query, text, opts)` tries to
match every character of `query` in order inside `text` (case-folded when
`!opts.caseSensitive`). It returns `null` when `query` is empty or no ordering
exists. Otherwise it returns the first (leftmost, non-backtracking) subsequence
match, which makes `positions`, `from`, `to`, and `score` **fully deterministic**
and therefore trivially testable.

**Deterministic scan.** For `query[i]`, the scan advances a `text` pointer to the
next character equal to `query[i]` (case-folded unless `caseSensitive`). This
yields a single deterministic `positions` array; `from = positions[0]`,
`to = positions[positions.length - 1] + 1`, `text = text.slice(from, to)`.

**Scoring — fzf-style, fixed constants (exported for deterministic tests).**

```ts
export const BASE_HIT = 10;
export const BONUS_CONSECUTIVE = 15; // pos[i] === pos[i-1] + 1
export const BONUS_BOUNDARY = 10;    // text start, or prev char is a boundary,
                                      // or camelCase/kebab-case boundary
export const BONUS_FIRST_CHAR = 10;  // the first matched character of the query
export const GAP_PENALTY = -1;       // per gap char between hits
```

For each matched position `i` (with `positions[i]`):

1. `score += BASE_HIT`.
2. If `i === 0`: `score += BONUS_FIRST_CHAR`.
3. Else:
   - if `positions[i] === positions[i-1] + 1`: `score += BONUS_CONSECUTIVE`.
   - `gap = positions[i] - positions[i-1] - 1`; if `gap > 0`: `score += gap * GAP_PENALTY`.
   - if `isBoundary(text, positions[i])`: `score += BONUS_BOUNDARY`.

`isBoundary(text, pos)` is true when `pos === 0`, **or** `text[pos-1]` is a
boundary character (`space`, `tab`, `\n`, `_`, `-`, `.`, `/`, `(`, `[`, `:`),
**or** it is a camelCase boundary (`text[pos-1]` is lowercase and `text[pos]` is
uppercase), **or** a kebab-case boundary (`text[pos-1]` is `-`/`_` and
`text[pos]` is a letter).

`score` is the simple sum; higher is better. Because the scan is leftmost-greedy,
the returned match is deterministic; we deliberately do **not** enumerate all
subsequence placements (keeps cost at O(n·m) and tests fully deterministic). The
scoring constants remain meaningful for ranking when callers compare multiple
matches (e.g. ranking palette candidates) and for ordering/understanding hits.

**`findFuzzyMatches(doc, query, opts)` — greedy, left-to-right, non-overlapping.**
From `start = 0`, at each `start` run `fuzzyMatch` on `doc.slice(start)`; if a
match is found, push `{ from: start + m.from, to: start + m.to, text: m.text }`
and advance `start` to `start + m.to`; otherwise `start++`. Stop at end of
document. Returns `[]` when `query` is empty or no match exists. Complexity
O(n·m) where `n = doc.length`, `m = query.length`.

**`replaceAllFuzzyMatches(doc, query, replacement, opts)`.** Walk
`findFuzzyMatches` and rebuild the document, concatenating unmatched slices
verbatim and substituting `replacement` for every matched `[from, to)` span.
Returns the original `doc` unchanged when there are no matches.

**Why self-build instead of an fzf port.** (1) **GOVERNANCE §6.3** requires
maintainer approval + license review for any new runtime dependency; a zero-dep
module avoids the gate entirely and adds no supply-chain surface. (2) Scoring
semantics are **fully under our control** and expressed with the fixed constants
above, so behaviour is stable and testable. (3) The module is small (~150 lines)
and naturally pure — a third-party port would add weight without buying anything
we need.

### Decision B — Integration with the existing search API

`SearchOptions` gains one optional field:

```ts
export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regexp?: boolean;
  fuzzy?: boolean; // NEW — opt-in subsequence matching
}
```

`findSearchMatches(doc, query, options)` and `replaceAllMatches(doc, query,
replacement, options)` delegate to the fuzzy module **when `options.fuzzy` is
truthy AND `options.regexp` is falsy**. Otherwise they keep their current
behaviour (the `buildSearchPattern` path), so the output is byte-for-byte
identical when `fuzzy` is unset.

**Priority rule — fuzzy wins.** When `options.fuzzy` is truthy, `regexp` and
`wholeWord` are **ignored**; the three modes are mutually exclusive. This
deliberately **corrects proposal R4's acceptance text** ("`fuzzy + regexp` →
regexp wins"), which contradicts the proposal's own "What Changes" section
("mutual exclusion, fuzzy priority") and the panel toggle design. Resolving in
favour of **fuzzy priority** because: (a) fuzzy is an explicit, user-visible
opt-in mode; (b) combining subsequence matching with regexp/whole-word is
undefined and error-prone; (c) the panel cannot keep regexp/whole-word toggles
meaningful while Fuzzy is on. When `fuzzy` is falsy the contradiction is moot —
behaviour is unchanged. This resolution is recorded here and reflected in the
spec delta for R4.

### Decision C — Search panel integration (CodeMirror 6)

- Add a **Fuzzy checkbox** to `NexusSearchPanel`. i18n key `fuzzy`. Add
  `fuzzy: string` to `SearchPluginLabels` and `DEFAULT_LABELS` (default `"Fuzzy"`),
  resolved through the existing `resolveLabel`/`resolveLabels` helpers (mirrors
  `regexp`/`byWord`). Toggling it disables / ignores `regexp` and `wholeWord`
  (mutual exclusion, Decision B).
- **State model.** Add a `StateEffect` `setFuzzyQuery` carrying
  `{ enabled: boolean; query: string; caseSensitive: boolean }`, and a
  `StateField` `fuzzyQueryField: { enabled: boolean; query: string; caseSensitive: boolean }`.
  On `commit()`:
  - If Fuzzy is **on**, the panel dispatches `setFuzzyQuery` with the real query
    **and** constructs a `SearchQuery` with an **empty `search`** string. An empty
    `search` means CM6 performs no literal highlight or navigation, while the real
    query lives in `fuzzyQueryField`.
  - If Fuzzy is **off**, the panel uses the existing `commit()` logic and also
    dispatches `setFuzzyQuery` with `enabled: false` to clear the field.
- **`FuzzySearchHighlighter` (ViewPlugin).** A new class mirroring
  `TableSearchHighlighter` (`index.ts:378`). It reuses `getCssHighlightSupport()`
  (`index.ts:150`) and the `CSS.highlights` + `Highlight` registry pattern. When
  `fuzzyQueryField.enabled` is true, the panel is open (`searchPanelOpen`), and
  the query is non-empty, it runs `findFuzzyMatches` over
  `view.state.doc.toString()` and registers every match range as a CSS
  `::highlight` under two names — `…-match` and `…-selected` — reusing the exact
  `match`/`selected` style convention (background colors via a
  `data-nexus-fuzzy-search-highlight` `<style>` element, names namespaced
  `nexus-fuzzy-search-<id>-{match,selected,style}`). The currently selected match
  (where `view.state.selection.main` covers the range) is registered under
  `-selected`, the rest under `-match`. When CSS highlights are unsupported, it
  degrades gracefully: no throw, no highlight (the `getCssHighlightSupport`
  guard already returns `null`).
- **Fuzzy-aware Next/Previous/Select-all navigation.**
  - When Fuzzy is on, the panel's Next/Previous buttons do **not** call CM6
    `findNext`/`findPrevious` (which cannot express subsequence matches). Instead,
    they compute the next/previous hit from `findFuzzyMatches(doc, query)` relative
    to `view.state.selection.main.head`, then
    `view.dispatch({ selection: EditorSelection.range(from, to), effects: EditorView.scrollIntoView(range, { y: "center" }) })`. Selection **wraps** at document
    boundaries.
  - "Select all" in Fuzzy mode selects every fuzzy match as a multi-range
    selection (`EditorSelection.create(matches.map(m => EditorSelection.range(m.from, m.to)))`). If the multi-selection wiring proves fragile during
    implementation, it may first implement Next/Previous and fall back to CM6
    `selectMatches` behaviour; that degraded path is tracked as **P1** in tasks.
- **Why reuse CSS `::highlight` (not a new mechanism).** It is already proven by
  the table highlighter, keeps a single highlighting convention across the
  package, and is directly observable in jsdom via the existing
  `installCssHighlightMock` test helper (see Decision E).

### Decision D — Accessibility (P1)

- The Fuzzy checkbox MUST carry a correct accessible name (`aria-label` derived
  from `SearchPluginLabels.fuzzy` and `role="checkbox"` via the native
  `<input type="checkbox">`) and reflect its checked state.
- The panel SHOULD announce the fuzzy match count and current index (e.g.
  `"3 of 12"`) using the panel's existing status/subscription channel so screen
  reader users get the same feedback as normal search. If the subscription wiring
  is costly, this is tracked as **P1** in tasks (the core fuzzy behaviour is P0).

### Decision E — Test strategy

- **`packages/plugin-search/test/fuzzy.test.ts` (NEW)** — pure-function unit
  tests: hit / no-hit (empty and non-subsequence), case-sensitivity, `positions`
  correctness, score ordering with the fixed constants, `replaceAllFuzzyMatches`,
  empty query → `[]`/original, and non-overlapping greedy matches.
- **Extend `packages/plugin-search/test/plugin-search.test.ts`** — open the panel
  with the existing `openSearchPanel`/`setupSearchPanel` helpers, toggle Fuzzy on,
  assert that Next/Previous move the selection to the next/previous fuzzy match,
  and assert that fuzzy hits appear as CSS `::highlight` ranges (reusing
  `installCssHighlightMock`). Also assert that **non-fuzzy behaviour is
  unchanged** (the existing cases must keep passing).
- **Why jsdom is sufficient.** The `plugin-*` test matrix only needs vitest unit
  tests; the CSS `::highlight` API is exercised via the `installCssHighlightMock`
  shim already used by the table-highlight tests. Manual verification in
  `apps/electron-demo` is recommended but not required for merge.

## Risks / Trade-offs

- **Leftmost-greedy scan may not maximise score.** We trade global score
  optimality for determinism and O(n·m) cost. Mitigation: the scoring constants are
  still exported and meaningful for ranking across documents; for a single
  `fuzzyMatch`, determinism is more valuable than picking the globally optimal
  placement. Revisit only if a concrete palette-ranking regression appears.
- **Next/Previous wrap + scroll.** Dispatching `scrollIntoView` on every nav may
  fight host scroll containers. Mitigation: `EditorView.scrollIntoView(..., { y:
  "center" })` is the CM6 idiom already used elsewhere; verify in electron demo.
- **Fuzzy `::highlight` vs table `::highlight` coexistence.** Two independent
  highlighter ViewPlugins share the same `CSS.highlights` registry with distinct
  name prefixes; no collision expected. Mitigation: isolated namespacing
  (`nexus-fuzzy-search-*` vs `nexus-table-search-*`).
- **Select-all multi-selection complexity.** Risk of surprising host behaviour if
  many ranges are selected. Mitigation: P1 fallback to CM6 `selectMatches`.
- **R4 wording contradiction.** Resolved by fuzzy-priority (Decision B). Risk: a
  reviewer expecting "regexp wins". Mitigation: documented here and in the spec
  delta; proposal R4 acceptance text should be updated to match.

## Migration Plan

- **No breaking changes.** `fuzzy` defaults to `false`; `SearchOptions`,
  `findSearchMatches`, `replaceAllMatches`, `NexusSearchPanel`, and all exported
  types keep their existing shapes (one additive optional field, one additive
  label, one new module, one new StateField/Effect pair).
- **Rollback.** Reverting this change restores prior behaviour exactly; no data
  schema, persisted state, or migration step is involved.
- **Docs.** New `packages/plugin-search/README.md` documents the `fuzzy` option
  and the exported fuzzy functions; `docs/ROADMAP.md` line 17 moves `planned` →
  `done` and "Needs OpenSpec" `No` → `Yes`; new `packages/plugin-search/CHANGELOG.md`
  gets an entry.

## Open Questions

- **Per-character vs span highlight (R1 open question).** v1 highlights the
  contiguous `[from, to)` span only; `positions` is retained in `fuzzyMatch` for a
  future per-character highlight. Does not affect the public contract.
- **Roadmap #17 flag.** Row currently reads "Needs OpenSpec: No"; this change adds
  new public API and a new capability, which `CONTRIBUTING.md §3.1` requires a
  proposal for. Recommend `Yes` on merge — maintainer confirmation requested.
- **Default `fuzzy` state on existing installs.** Kept `false` (chosen). Safe
  because `findSearchMatches` currently ignores unknown option keys.
- **Select-all multi-selection.** Implemented as P0-next/prev + P1 select-all
  fallback; confirm during implementation whether full multi-selection is worth
  the complexity.
- **R4 acceptance wording.** Proposal R4 still says "regexp wins"; it should be
  edited to "fuzzy wins" to match this design's Decision B.
