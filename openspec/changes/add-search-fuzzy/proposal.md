# Change: Add fuzzy matching mode to @floatboat/nexus-plugin-search

## Why

`@floatboat/nexus-plugin-search` today supports only exact literal, whole-word,
and regexp matching (`packages/plugin-search/src/index.ts` — `SearchOptions`,
`buildSearchPattern`, `findSearchMatches`, `replaceAllMatches`). Those modes
require the user to type the target text (near-)exactly. That fails the two
highest-value search surfaces in a Markdown editor: a **command palette** (where
users recall a command by a few scattered characters, e.g. `cmdplt` →
`commandPalette`) and **tolerant file / symbol lookup** when spelling or casing
is uncertain. Roadmap item **#17 (Fuzzy search, `plugin-search`, P2, planned)**
calls this out explicitly and notes it "needs [a] backtracking matcher".

Fuzzy / subsequence matching is a well-understood, cheap primitive (the fzf /
VS Code command-palette style). Adding it inside `plugin-search` — rather than
leaving it to every host — keeps the editor engine competitive on PKM and
command-palette use cases without pushing UI concerns into host applications
(see `GOVERNANCE.md §4`, headless scope). It is additive: existing exact
behaviour is preserved unchanged, so the risk to current API consumers is zero.

## What Changes

- **New pure module `packages/plugin-search/src/fuzzy.ts`** exposing three
  dependency-free functions:
  - `fuzzyMatch(query, text, opts)` — fzf-style subsequence scorer. Returns
    `null` on no match, otherwise `{ score, from, to, text, positions }` where
    `positions` is the list of matched character offsets inside `[from, to)` for
    fine-grained highlighting.
  - `findFuzzyMatches(doc, query, opts)` — returns non-overlapping,
    document-order `SearchMatch[]` (greedy, left-to-right, first match wins)
    for highlight + navigation.
  - `replaceAllFuzzyMatches(doc, query, replacement, opts)` — returns a new
    document string with every fuzzy match replaced.
  - Scoring bonuses: **consecutive hits**, **word-boundary** (space/`_`) starts,
    **start-of-text / start-of-word** hits, and **camelCase / kebab-case
    boundaries**; a **gap penalty** for non-adjacent hits. `opts` carries at
    least `caseSensitive`.
- **Extend `SearchOptions`** with `fuzzy?: boolean`. `findSearchMatches` and
  `replaceAllMatches` delegate to the fuzzy module when `fuzzy` is truthy and
  `regexp` is falsy.
- **Search panel `Fuzzy` toggle** — a checkbox with i18n key `fuzzy` added to
  `SearchPluginLabels` (default label "Fuzzy"). Toggling it disables /
  supersedes `regexp` and `wholeWord` (mutual exclusion, fuzzy priority), so the
  three matching modes never combine.
- **CSS `::highlight` highlighting for fuzzy hits**, reusing the existing
  `getCssHighlightSupport()` detection and the `TableSearchHighlighter` registry
  pattern (`index.ts:150`, `index.ts:378`) — no new highlight mechanism is
  introduced; the same `Highlight` + `CSS.highlights` registry is reused.
- **Fuzzy-aware next / previous navigation** — selecting the next / previous
  fuzzy match in document order (independent of CodeMirror's regex `findNext`
  / `findPrevious`, which cannot represent subsequence matches).

No **BREAKING** changes. Every existing public function, its signature, and its
default behaviour are preserved. `fuzzy` defaults to `false`, so out-of-the-box
output is byte-for-byte identical to today.

## Impact

- **Affected specs:**
  - `search` (NEW capability) — fuzzy matching contract (pure functions,
    scoring semantics, delegation rules, panel toggle, highlighting, navigation).
- **Affected code:**
  - `packages/plugin-search/src/fuzzy.ts` (NEW) — the matcher module.
  - `packages/plugin-search/src/index.ts` (MODIFY) — `SearchOptions.fuzzy`,
    delegation in `findSearchMatches` / `replaceAllMatches`, panel `Fuzzy`
    checkbox + `SearchPluginLabels.fuzzy`, fuzzy highlight + nav wiring.
  - `packages/plugin-search/test/*` (NEW / MODIFY) — unit tests for the matcher
    and integration tests for the panel toggle + highlight.
  - `README.md` — document the new `fuzzy` option and exported functions.
  - `docs/ROADMAP.md` — item #17 status `planned` → `done`; recommend correcting
    its "Needs OpenSpec" column from `No` to `Yes` (this change introduces new
    public API and a new capability, which `CONTRIBUTING.md §3.1` requires a
    proposal for).
  - `CHANGELOG.md` (NEW, package-level) — entry under `plugin-search`.
- **New external dependencies:** **none**. The fuzzy matcher is a small,
  self-contained TypeScript module with no third-party imports. This satisfies
  `GOVERNANCE.md §6.3` (no new runtime dependency → no license review, no
  maintainer dependency-approval gate). A third-party library (e.g. an fzf port)
  was explicitly evaluated and rejected to stay dependency-free and to keep
  scoring semantics fully under our control.
- **Non-goals (explicitly out of scope):**
  - **Replacing core search.** Fuzzy is opt-in via `fuzzy: true`; the existing
    literal / whole-word / regexp paths and `EditorAPI` search behaviour are
    untouched.
  - **Locale-aware sentence / token segmentation** (e.g. `Intl.Segmenter`).
    Matching is character / boundary based; no language model or segmentation.
  - **Realtime-collaboration highlight sync.** Fuzzy highlight is local to the
    current editor view; CRDT/OT sync of highlight ranges is a separate concern
    (roadmap #18).
  - **Ranking matches by edit distance / Levenshtein.** We use subsequence
    scoring (fzf-style), not fuzzy-edit-distance; transpositions are not scored
    as matches within this change.
  - **A standalone command-palette UI.** This change only provides the matching
    engine; host applications build the palette on top.

## User Stories & Requirements Pool

**User stories**

- As a note writer, I want to type `cmdplt` and have it match `commandPalette`
  so I can find symbols without exact spelling.
- As an editor user, I want a `Fuzzy` toggle in the search panel so I can switch
  between exact and approximate matching without leaving the panel.
- As a power user, I want fuzzy hits highlighted and reachable via Next /
  Previous so I can step through results exactly like normal search.
- As a host developer, I want the fuzzy matcher exported and dependency-free so
  I can reuse it in my own command palette.

**Requirements pool**

| ID  | Priority | Requirement | Acceptance criteria |
|-----|----------|-------------|---------------------|
| R1  | P0 | `fuzzyMatch(query, text, opts)` returns a scored subsequence match or `null`. | Returns `null` when `query` is empty or not a subsequence. Otherwise returns `{ score, from, to, text, positions }`; `positions` lists matched offsets in `[from, to)`. Consecutive / word-boundary / start-of-word / camelCase hits score higher; gaps reduce score. `caseSensitive` honoured. |
| R2  | P0 | `findFuzzyMatches(doc, query, opts)` returns `SearchMatch[]` for the whole doc. | Non-overlapping, greedy, left-to-right matches in document order. Empty array when no match or `query` empty. Pure (no DOM, no CM). |
| R3  | P0 | `replaceAllFuzzyMatches(doc, query, replacement, opts)` returns a replaced doc. | Every fuzzy match (per R2) replaced; all other text unchanged; returns original `doc` when nothing matches. |
| R4  | P0 | `SearchOptions.fuzzy` delegates `findSearchMatches` / `replaceAllMatches`. | When `fuzzy` truthy **and** `regexp` falsy, the two functions route to the fuzzy module. When `fuzzy` falsy, behaviour is unchanged. `fuzzy + regexp` → fuzzy wins (regexp ignored). |
| R5  | P0 | Search panel exposes a `Fuzzy` checkbox (i18n key `fuzzy`). | Checkbox present; label overridable via `SearchPluginLabels.fuzzy`. Enabling it disables / ignores `regexp` and `wholeWord` (mutual exclusion, fuzzy priority). Toggling updates the active query. |
| R6  | P0 | Fuzzy hits are highlighted via CSS `::highlight`, reusing `getCssHighlightSupport` / `TableSearchHighlighter`. | When CSS highlight is unsupported, degrades gracefully (no throw, no highlight). Match + selected styles reuse the existing registry/style pattern. |
| R7  | P0 | Fuzzy-aware Next / Previous navigation. | Selecting next/previous moves the cursor selection to the next/previous fuzzy match in document order and scrolls it into view; wraps at boundaries. |
| R8  | P1 | Fuzzy-aware "select all" matches. | A control selects every fuzzy match in the document (equivalent to `selectMatches` for fuzzy). |
| R9  | P1 | Accessibility for the fuzzy mode. | The `Fuzzy` toggle has a correct `aria-label` / role; the panel announces match count and current match index (e.g. "3 of 12") for fuzzy results. |
| R10 | Deferred | Configurable scoring weights. | **Not part of this change.** Scoring uses fixed, exported constants (`BASE_HIT`, `BONUS_*`, `GAP_PENALTY`) for deterministic behaviour and tests. A future change may add `opts.scoring` to tune weights without altering defaults. |
| R11 | P2 | Public matcher API exposure. | `fuzzyMatch` / `findFuzzyMatches` / `replaceAllFuzzyMatches` are exported from the package entry for host reuse. |

## Open Questions

- **Roadmap flag:** item #17 currently reads "Needs OpenSpec: No". This change
  adds new public API and a new capability, which `CONTRIBUTING.md §3.1` says
  requires a proposal. Recommend updating the row to `Yes` when this proposal is
  merged — confirmation from a maintainer is requested.
- **Default `fuzzy` state on existing installs:** keep `false` (chosen above) —
  confirm no host relies on `findSearchMatches` treating unknown options as
  truthy (safe: it currently ignores unknown keys).
- **Per-character vs span highlight:** R1 emits `positions` so R6 *can* highlight
  individual matched characters; v1 may highlight the contiguous `[from, to)`
  span only. Decide at implementation time; does not affect the public contract.
