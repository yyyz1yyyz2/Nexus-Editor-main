# Search Spec — Fuzzy matching mode

## ADDED Requirements

### Requirement: Fuzzy matching pure API

The package SHALL export three dependency-free pure functions from
`packages/plugin-search/src/fuzzy.ts` — `fuzzyMatch`, `findFuzzyMatches`, and
`replaceAllFuzzyMatches` — and SHALL re-export them (along with `SearchOptions`)
from the package entry point for host reuse. The functions SHALL NOT touch the
DOM or CodeMirror; they SHALL operate on plain strings and the existing
`SearchMatch` type.

`fuzzyMatch(query, text, opts?)` SHALL return a scored subsequence match
`{ score, from, to, text, positions }` or `null`. It SHALL return `null` when
`query` is empty or is not a subsequence of `text`. When `opts.caseSensitive` is
false (the default), matching SHALL be case-insensitive. `positions` SHALL list
the matched character offsets inside the `[from, to)` span. Scoring SHALL use the
fixed constants `BASE_HIT = 10`, `BONUS_CONSECUTIVE = 15`, `BONUS_BOUNDARY = 10`,
`BONUS_FIRST_CHAR = 10`, and `GAP_PENALTY = -1` (consecutive / word-boundary /
start-of-word / camelCase-kebab boundaries raise the score; gaps lower it).

`findFuzzyMatches(doc, query, opts?)` SHALL return a non-overlapping, greedy,
left-to-right, non-overlapping, in document order `SearchMatch[]`. It SHALL
return `[]` when `query` is empty or no match exists.

`replaceAllFuzzyMatches(doc, query, replacement, opts?)` SHALL return a new
document string with every fuzzy match replaced and all other text unchanged. It
SHALL return the original `doc` when nothing matches.

`SearchOptions` SHALL gain an optional `fuzzy?: boolean` field. When `fuzzy` is
truthy and `regexp` is falsy, `findSearchMatches` and `replaceAllMatches` SHALL
route to the fuzzy module. When `fuzzy` is falsy, their behaviour SHALL be
unchanged. When `fuzzy` is truthy, `regexp` and `wholeWord` SHALL be ignored
(fuzzy priority; the three modes are mutually exclusive).

#### Scenario: Subsequence match returns a scored span

- **WHEN** `fuzzyMatch("cplt", "commandPalette")` is invoked (case-insensitive)
- **THEN** the result SHALL NOT be `null`
- **AND** `positions` SHALL contain the offsets of `c`, `p`, `l`, `t` in order
- **AND** `score` SHALL be greater than `BASE_HIT * 4`

#### Scenario: Empty or non-subsequence query returns null

- **WHEN** `fuzzyMatch("", "abc")` or `fuzzyMatch("zx", "abc")` is invoked
- **THEN** the result SHALL be `null` in both cases

#### Scenario: Case sensitivity is honoured

- **WHEN** `fuzzyMatch("AB", "a-b", { caseSensitive: true })` is invoked
- **THEN** the result SHALL be `null`
- **AND** `fuzzyMatch("AB", "a-b")` (default, case-insensitive) SHALL NOT be `null`

#### Scenario: findFuzzyMatches returns non-overlapping document-order matches

- **WHEN** `findFuzzyMatches("alpha beta alpha", "al")` is invoked
- **THEN** the result SHALL be a `SearchMatch[]` whose entries are non-overlapping
  and ordered by `from` ascending

#### Scenario: replaceAllFuzzyMatches replaces every match

- **WHEN** `replaceAllFuzzyMatches("cat scatter cat", "ct", "X")` is invoked
- **THEN** the returned string SHALL have every fuzzy match replaced
- **AND** unmatched text (the inner `scatter`) SHALL be preserved
- **AND** `replaceAllFuzzyMatches("nothing", "zz", "X")` SHALL equal `"nothing"`

#### Scenario: Delegation via SearchOptions.fuzzy

- **WHEN** `findSearchMatches("commandPalette", "cplt", { fuzzy: true })` is invoked
- **THEN** it SHALL route to the fuzzy matcher and return a non-empty match
- **AND** `findSearchMatches("commandPalette", "cplt")` (no `fuzzy`) SHALL return `[]`

#### Scenario: Fuzzy priority over regexp

- **WHEN** `findSearchMatches("commandPalette", "cplt", { fuzzy: true, regexp: true })`
  is invoked
- **THEN** the fuzzy route SHALL be used and `regexp` SHALL be ignored (NOT a regex
  evaluation of `cplt`)

#### Scenario: Exported from package entry

- **WHEN** a host imports `@floatboat/nexus-plugin-search`
- **THEN** `fuzzyMatch`, `findFuzzyMatches`, and `replaceAllFuzzyMatches` SHALL be
  available named exports

### Requirement: Search panel fuzzy toggle

`NexusSearchPanel` SHALL expose a **Fuzzy** checkbox with the i18n key `fuzzy`.
The label SHALL be overridable via `SearchPluginLabels.fuzzy` and SHALL default to
`"Fuzzy"`. Enabling the Fuzzy toggle SHALL disable / ignore the `regexp` and
`wholeWord` toggles (mutual exclusion, fuzzy priority). Toggling Fuzzy SHALL update
the active query used for matching and highlighting.

#### Scenario: Checkbox present with overridable label

- **WHEN** the search panel is opened with `labels: { fuzzy: "近似" }`
- **THEN** a checkbox with the i18n key `fuzzy` SHALL be rendered
- **AND** its visible label SHALL be `"近似"`
- **AND** with no `labels.fuzzy` override the label SHALL be `"Fuzzy"`

#### Scenario: Enabling Fuzzy ignores regexp and whole-word

- **WHEN** the Fuzzy checkbox is enabled while `regexp` and `wholeWord` are checked
- **THEN** matching SHALL use fuzzy semantics
- **AND** `regexp` and `wholeWord` SHALL be treated as ignored for the active query

### Requirement: Fuzzy match highlighting

When the Fuzzy mode is active, the panel is open, and the query is non-empty, fuzzy
hits SHALL be highlighted via CSS `::highlight`, reusing the existing
`getCssHighlightSupport()` detection and the `TableSearchHighlighter` registry /
style convention (`match` and `selected` highlight sets). When CSS highlight
support is unavailable, the highlighter SHALL degrade gracefully — no throw and no
highlight.

#### Scenario: Fuzzy hits highlighted through CSS ::highlight

- **WHEN** Fuzzy mode is active, the panel is open, and the query matches hits in
  the document
- **THEN** each hit SHALL be registered as a CSS `::highlight` range (match set,
  and selected set for the active match)
- **AND** the highlight SHALL use the existing `match` / `selected` style convention

#### Scenario: Graceful degradation without CSS highlight support

- **WHEN** the document environment does not support `CSS.highlights`
- **THEN** enabling Fuzzy SHALL NOT throw
- **AND** no `::highlight` registrations SHALL be created

### Requirement: Fuzzy navigation

When Fuzzy mode is active, the panel's Next and Previous controls SHALL move the
editor selection to the next / previous fuzzy match in document order (computed
from `findFuzzyMatches` relative to the current selection head) and scroll it into
view. Navigation SHALL wrap at document boundaries. The panel's Select-all control
SHALL select every fuzzy match in the document.

#### Scenario: Next moves to the next fuzzy match and scrolls

- **WHEN** Fuzzy mode is active and the user activates Next from within a match
- **THEN** the selection SHALL move to the next fuzzy match
- **AND** that match SHALL be scrolled into view

#### Scenario: Previous wraps at the start

- **WHEN** Fuzzy mode is active and the user activates Previous while on the first
  match
- **THEN** the selection SHALL wrap to the last fuzzy match in the document

#### Scenario: Select all selects every fuzzy match

- **WHEN** Fuzzy mode is active and the user activates Select all
- **THEN** every fuzzy match SHALL become part of the editor selection
- **AND** the count of selected ranges SHALL equal the number of fuzzy matches

### Requirement: Fuzzy mode accessibility

The Fuzzy toggle SHALL have a correct accessible name and role. The panel SHALL
announce the fuzzy match count and the current match index (e.g. `"3 of 12"`) so
screen-reader users receive feedback equivalent to normal search.

#### Scenario: Toggle has an accessible name

- **WHEN** the Fuzzy checkbox is rendered
- **THEN** it SHALL expose a correct `aria-label` (derived from
  `SearchPluginLabels.fuzzy`) and `role="checkbox"`

#### Scenario: Panel announces match position

- **WHEN** Fuzzy mode is active and there are matches
- **THEN** the panel SHALL announce the current match index and total count
  (e.g. `"3 of 12"`)
