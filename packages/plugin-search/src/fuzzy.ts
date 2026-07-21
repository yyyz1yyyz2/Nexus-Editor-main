/**
 * Dependency-free fuzzy / subsequence matcher.
 *
 * This module exposes three pure functions — `fuzzyMatch`, `findFuzzyMatches`
 * and `replaceAllFuzzyMatches` — plus the fixed scoring constants used by
 * `fuzzyMatch`. It does NOT touch the DOM or CodeMirror, so it is fully
 * unit-testable and can be reused by host applications (e.g. a command
 * palette) independently of the search panel.
 */

import type { SearchMatch } from "./index";

/** Base score awarded for every matched character. */
export const BASE_HIT = 10;

/** Bonus awarded when a matched character directly follows the previous one. */
export const BONUS_CONSECUTIVE = 15;

/** Bonus awarded when a matched character sits on a word / camelCase / kebab boundary. */
export const BONUS_BOUNDARY = 10;

/** Bonus awarded for the first matched character of the query. */
export const BONUS_FIRST_CHAR = 10;

/** Penalty (negative) applied per character of gap between two matched characters. */
export const GAP_PENALTY = -1;

/** Options accepted by the fuzzy matcher. */
export interface FuzzyOptions {
  /**
   * When `true`, matching is case-sensitive. Defaults to `false`
   * (case-insensitive) to mirror the rest of the search package.
   */
  caseSensitive?: boolean;
  /**
   * When `true`, `fuzzyMatch` returns the globally highest-scoring subsequence
   * match (computed with a small dynamic program) instead of the default
   * leftmost, non-backtracking match.
   *
   * Use this when ranking candidates (e.g. a command palette): the returned
   * `score` reflects the best possible alignment. It does NOT change the
   * deterministic document-order behaviour of `findFuzzyMatches`, which always
   * uses the leftmost match for stable navigation. Intended for short,
   * single-string inputs — whole-document scanning should keep `bestMatch`
   * off.
   */
  bestMatch?: boolean;
}

/** A scored subsequence match inside a single `text`. */
export interface FuzzyMatch {
  /** Total score for this match (higher is better). */
  score: number;
  /** Inclusive start offset of the matched span inside `text`. */
  from: number;
  /** Exclusive end offset of the matched span inside `text`. */
  to: number;
  /** The matched substring: `text.slice(from, to)`. */
  text: string;
  /** Offsets of every matched character, inside `[from, to)`. */
  positions: number[];
}

const BOUNDARY_CHARS = [" ", "\t", "\n", "_", "-", ".", "/", "(", "[", ":"];

function isBoundaryChar(char: string): boolean {
  return BOUNDARY_CHARS.includes(char);
}

function isLowerCase(char: string): boolean {
  return char !== char.toUpperCase() && char === char.toLowerCase();
}

function isUpperCase(char: string): boolean {
  return char !== char.toLowerCase() && char === char.toUpperCase();
}

/**
 * Whether `text[pos]` begins a new word / boundary segment.
 *
 * A boundary is a code/separator character
 * (`space`/`tab`/`\n`/`_`/`-`/`.`/`/`/`(`/`[`/`:`) immediately before, a
 * camelCase transition (lowercase → uppercase), or a kebab-case transition
 * (`-`/`_` followed by a letter).
 *
 * The very start of the text (`pos <= 0`) is intentionally NOT a boundary here:
 * matching at position 0 is already rewarded by `BONUS_FIRST_CHAR`, so awarding
 * `BONUS_BOUNDARY` as well would make every first match trivially score it.
 */
function isBoundary(text: string, pos: number): boolean {
  if (pos <= 0) {
    return false;
  }
  const prev = text[pos - 1];
  const curr = text[pos];

  // Separator / code character immediately before (space, tab, newline, `_`,
  // `-`, `.`, `/`, `(`, `[`, `:`). This already covers kebab-case (`-`/`_`
  // followed by any character), so no extra branch is required.
  if (isBoundaryChar(prev)) {
    return true;
  }
  // camelCase: lowercase letter followed by an uppercase letter.
  if (isLowerCase(prev) && isUpperCase(curr)) {
    return true;
  }
  return false;
}

/**
 * Match `query` as a subsequence of `text`.
 *
 * Returns `null` when `query` is empty or not a subsequence of `text`.
 * Otherwise returns the first (leftmost, non-backtracking) subsequence match,
 * which makes `positions`, `from`, `to` and `score` fully deterministic and
 * therefore trivially testable.
 */
/**
 * Find `query` as a leftmost, non-backtracking subsequence of `text`, where
 * both are ALREADY normalized (lower-cased unless case-sensitive). `fromIndex`
 * lets the caller resume scanning inside `text` without re-allocating a slice
 * or re-normalizing.
 *
 * Returns the absolute character offsets of the matched characters, or `null`
 * when `query` is not a subsequence of `text[fromIndex..]`.
 */
function matchSubsequence(
  normalizedQuery: string,
  normalizedText: string,
  fromIndex: number,
): number[] | null {
  const positions: number[] = [];
  let textIndex = fromIndex;
  for (let queryIndex = 0; queryIndex < normalizedQuery.length; queryIndex++) {
    const target = normalizedQuery[queryIndex];
    let found = -1;
    for (; textIndex < normalizedText.length; textIndex++) {
      if (normalizedText[textIndex] === target) {
        found = textIndex;
        break;
      }
    }
    if (found === -1) {
      return null;
    }
    positions.push(found);
    textIndex = found + 1;
  }
  return positions;
}

/**
 * Find the globally highest-scoring subsequence match of `normalizedQuery` in
 * `normalizedText`, where both are ALREADY normalized (lower-cased unless
 * case-sensitive).
 *
 * Unlike `matchSubsequence` (which returns the first / leftmost alignment),
 * this uses a small dynamic program over `dp[i][j]` = best score for
 * `query[0..i-1]` ending with `query[i-1]` matched at text index `j`. The
 * per-position scoring is identical to `scorePositions`, so the reconstructed
 * `positions` re-scored by `scorePositions` equals the DP optimum.
 *
 * `originalText` is the non-normalized string so boundary / camelCase detection
 * sees real casing. Returns `null` when `query` is not a subsequence of `text`.
 *
 * Cost is `O(m · n²)`; this is meant for short, single-string inputs (host
 * command palettes), not whole-document scanning.
 */
function matchBestSubsequence(
  normalizedQuery: string,
  normalizedText: string,
  originalText: string,
): number[] | null {
  const m = normalizedQuery.length;
  const n = normalizedText.length;
  if (m === 0) {
    return null;
  }

  const NEGATIVE_INFINITY = Number.NEGATIVE_INFINITY;
  const dp: number[][] = Array.from({ length: m }, () =>
    new Array<number>(n).fill(NEGATIVE_INFINITY),
  );
  const back: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(-1));

  for (let j = 0; j < n; j++) {
    if (normalizedText[j] !== normalizedQuery[0]) {
      continue;
    }
    let score = BASE_HIT + BONUS_FIRST_CHAR;
    if (isBoundary(originalText, j)) {
      score += BONUS_BOUNDARY;
    }
    dp[0][j] = score;
    back[0][j] = -1;
  }

  for (let i = 1; i < m; i++) {
    const queryChar = normalizedQuery[i];
    for (let j = 0; j < n; j++) {
      if (normalizedText[j] !== queryChar) {
        continue;
      }
      let best = NEGATIVE_INFINITY;
      let bestK = -1;
      for (let k = 0; k < j; k++) {
        const prev = dp[i - 1][k];
        if (prev === NEGATIVE_INFINITY) {
          continue;
        }
        let score = prev + BASE_HIT;
        if (j === k + 1) {
          score += BONUS_CONSECUTIVE;
        } else {
          score += (j - k - 1) * GAP_PENALTY;
        }
        if (isBoundary(originalText, j)) {
          score += BONUS_BOUNDARY;
        }
        if (score > best) {
          best = score;
          bestK = k;
        }
      }
      if (bestK !== -1) {
        dp[i][j] = best;
        back[i][j] = bestK;
      }
    }
  }

  let bestEnd = -1;
  let bestScore = NEGATIVE_INFINITY;
  for (let j = 0; j < n; j++) {
    if (dp[m - 1][j] > bestScore) {
      bestScore = dp[m - 1][j];
      bestEnd = j;
    }
  }
  if (bestEnd === -1) {
    return null;
  }

  const positions = new Array<number>(m);
  let cursor = bestEnd;
  for (let i = m - 1; i >= 0; i--) {
    positions[i] = cursor;
    cursor = back[i][cursor];
  }
  return positions;
}

/**
 * Score a matched subsequence. `text` is the ORIGINAL (non-normalized) string so
 * that camelCase / boundary detection sees real casing.
 */
function scorePositions(text: string, positions: number[]): number {
  let score = 0;
  for (let i = 0; i < positions.length; i++) {
    score += BASE_HIT;
    if (i === 0) {
      // The first matched character always earns the first-char bonus. A
      // leading camelCase / kebab match still scores BONUS_BOUNDARY below.
      score += BONUS_FIRST_CHAR;
    } else {
      if (positions[i] === positions[i - 1] + 1) {
        score += BONUS_CONSECUTIVE;
      }
      const gap = positions[i] - positions[i - 1] - 1;
      if (gap > 0) {
        score += gap * GAP_PENALTY;
      }
    }
    if (isBoundary(text, positions[i])) {
      score += BONUS_BOUNDARY;
    }
  }
  return score;
}

/**
 * Match `query` as a subsequence of `text`.
 *
 * Returns `null` when `query` is empty or not a subsequence of `text`.
 * Otherwise returns the first (leftmost, non-backtracking) subsequence match,
 * which makes `positions`, `from`, `to` and `score` fully deterministic and
 * therefore trivially testable.
 */
export function fuzzyMatch(
  query: string,
  text: string,
  opts: FuzzyOptions = {},
): FuzzyMatch | null {
  if (!query) {
    return null;
  }

  const caseSensitive = opts.caseSensitive ?? false;
  const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());
  const normalizedQuery = normalize(query);
  const normalizedText = normalize(text);
  const positions = opts.bestMatch
    ? matchBestSubsequence(normalizedQuery, normalizedText, text)
    : matchSubsequence(normalizedQuery, normalizedText, 0);
  if (!positions) {
    return null;
  }

  const from = positions[0];
  const to = positions[positions.length - 1] + 1;
  return {
    score: scorePositions(text, positions),
    from,
    to,
    text: text.slice(from, to),
    positions,
  };
}

/**
 * Find every non-overlapping fuzzy match in `doc`, in document order.
 *
 * `doc` and `query` are normalized exactly once; the inner scan resumes from the
 * previous match end without re-slicing or re-normalizing, so cost is roughly
 * linear in the document length rather than quadratic. Returns `[]` when
 * `query` is empty or no match exists.
 */
export function findFuzzyMatches(
  doc: string,
  query: string,
  opts: FuzzyOptions = {},
): SearchMatch[] {
  const matches: SearchMatch[] = [];
  if (!query) {
    return matches;
  }

  const caseSensitive = opts.caseSensitive ?? false;
  const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());
  const normalizedQuery = normalize(query);
  const normalizedDoc = normalize(doc);

  let start = 0;
  while (start < doc.length) {
    const positions = matchSubsequence(normalizedQuery, normalizedDoc, start);
    if (!positions) {
      start += 1;
      continue;
    }
    const from = positions[0];
    const to = positions[positions.length - 1] + 1;
    matches.push({
      from,
      to,
      text: doc.slice(from, to),
    });
    start = to;
  }

  return matches;
}

/**
 * Replace every fuzzy match in `doc` with `replacement`.
 *
 * Unmatched text is preserved verbatim. Returns the original `doc` unchanged
 * when there are no matches (including when `query` is empty).
 */
export function replaceAllFuzzyMatches(
  doc: string,
  query: string,
  replacement: string,
  opts: FuzzyOptions = {},
): string {
  const matches = findFuzzyMatches(doc, query, opts);
  if (matches.length === 0) {
    return doc;
  }

  let result = "";
  let cursor = 0;
  for (const match of matches) {
    result += doc.slice(cursor, match.from);
    result += replacement;
    cursor = match.to;
  }
  result += doc.slice(cursor);
  return result;
}
