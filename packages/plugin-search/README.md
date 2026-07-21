# @floatboat/nexus-plugin-search

Search, replace, and navigation for
[Nexus-Editor](https://github.com/floatboatai/Nexus-Editor). Provides
literal, whole-word, and regexp matching plus an opt-in **fuzzy /
subsequence** matcher (command-palette style).

- **Zero new runtime dependencies** — the fuzzy matcher is a small, dependency-free
  TypeScript module.
- **Headless-friendly** — all matching logic is pure and reusable outside the
  editor (e.g. a host command palette), not just inside the search panel.
- **Accessible** — the search panel reuses the editor's i18n/label system.

## Install

```bash
pnpm add @floatboat/nexus-plugin-search @floatboat/nexus-core
```

## Quick start

```ts
import { createEditor } from "@floatboat/nexus-core";
import { createSearchPlugin } from "@floatboat/nexus-plugin-search";

const editor = createEditor({
  container: document.getElementById("editor")!,
  initialValue: "# Hello\n\nStart typing...",
  plugins: [createSearchPlugin()]
});
```

Open the panel with the editor's search keybinding (⌘/Ctrl-F). The panel exposes
**Match case**, **Regexp**, **By word**, and **Fuzzy** toggles.

## Fuzzy matching

Fuzzy matching finds a query as a **subsequence** of the text (case-insensitive
by default). This powers forgiving lookups such as `cmdplt` → `commandPalette`.

Fuzzy is **opt-in** and mutually exclusive with `regexp` / `wholeWord`: when
`fuzzy` is enabled those toggles are ignored (fuzzy priority). When `fuzzy` is
unset, every existing behaviour is byte-for-byte unchanged.

### Options

`SearchOptions` gains one optional field:

```ts
interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regexp?: boolean;
  /** Opt-in subsequence / fuzzy matching. Ignored unless `regexp` is falsy. */
  fuzzy?: boolean;
}
```

`findSearchMatches` and `replaceAllMatches` delegate to the fuzzy module when
`fuzzy` is truthy and `regexp` is falsy.

### Exported matcher functions

The fuzzy matcher is also exported from the package entry for host reuse:

```ts
import {
  fuzzyMatch,
  findFuzzyMatches,
  replaceAllFuzzyMatches,
  BASE_HIT,
  BONUS_CONSECUTIVE,
  BONUS_BOUNDARY,
  BONUS_FIRST_CHAR,
  GAP_PENALTY
} from "@floatboat/nexus-plugin-search";
```

```ts
import { fuzzyMatch, findFuzzyMatches, replaceAllFuzzyMatches } from "@floatboat/nexus-plugin-search";

// Single scored match, or null when the query is not a subsequence.
fuzzyMatch("cplt", "commandPalette");
// → { score: 52, from: 0, to: 12, text: "commandPalet", positions: [0, 7, 9, 11] }

// All non-overlapping, document-order matches in a document.
findFuzzyMatches("alpha beta alpha", "al");
// → [{ from: 0, to: 2, text: "al" }, { from: 11, to: 13, text: "al" }]

// Replace every fuzzy match (each replacement spans the contiguous run the
// subsequence covers, so "scatter" → "sXter").
replaceAllFuzzyMatches("cat scatter cat", "ct", "X");
// → "X sXter X"
```

The matcher is deterministic: `fuzzyMatch` returns the leftmost, non-backtracking
subsequence, so `positions`, `from`, `to`, and `score` are always reproducible.
Scoring uses fixed constants — `BASE_HIT`, `BONUS_CONSECUTIVE`, `BONUS_BOUNDARY`,
`BONUS_FIRST_CHAR`, `GAP_PENALTY` — that are exported for reference and for
ranking multiple candidates (e.g. palette items).

Pass `bestMatch: true` to `fuzzyMatch` to return the **globally highest-scoring**
alignment instead of the leftmost one. Both `positions` and `score` are
reproducible; the scoring formula is identical, only the chosen alignment
differs. This is intended for ranking (e.g. ordering command-palette items by
`score`) and does **not** change the deterministic document-order behaviour of
`findFuzzyMatches` (used for navigation), which always uses the leftmost match.

```ts
import { fuzzyMatch } from "@floatboat/nexus-plugin-search";

// Leftmost, deterministic match (default):
fuzzyMatch("ab", "a c a b");
// → { from: 0, to: 7, text: "a c a b", positions: [0, 6], score: 35 }

// Highest-scoring alignment (bestMatch):
fuzzyMatch("ab", "a c a b", { bestMatch: true });
// → { from: 4, to: 7, text: "a b", positions: [4, 6], score: 49 }
```

```ts
interface FuzzyOptions {
  /** When false (default), matching is case-insensitive. */
  caseSensitive?: boolean;
  /**
   * When true, `fuzzyMatch` returns the globally highest-scoring subsequence
   * (computed with a small dynamic program) instead of the default leftmost
   * match. Useful for ranking candidates; does not affect `findFuzzyMatches`.
   */
  bestMatch?: boolean;
}

interface FuzzyMatch {
  score: number;
  from: number;
  to: number;
  text: string;
  positions: number[];
}
```

### Panel behaviour

When **Fuzzy** is enabled in the panel:

- Hits are highlighted with the same CSS `::highlight` registry/style convention
  used by the table highlighter (`nexus-fuzzy-search-<id>-{match,selected,style}`).
  Where CSS highlights are unsupported, highlighting degrades gracefully (no
  throw, no highlight).
- **Next** / **Previous** move the selection to the next / previous fuzzy match
  in document order and scroll it into view, wrapping at document boundaries.
- **Select all** selects every fuzzy match as a multi-range selection.

### Labels

The **Fuzzy** toggle label is overridable via `SearchPluginLabels.fuzzy`
(default `"Fuzzy"`), resolved through the panel's existing label system:

```ts
createSearchPlugin({ labels: { fuzzy: "近似" } });
```
