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

  if (isBoundaryChar(prev)) {
    return true;
  }
  // camelCase: lowercase letter followed by an uppercase letter.
  if (isLowerCase(prev) && isUpperCase(curr)) {
    return true;
  }
  // kebab-case: `-`/`_` followed by a letter.
  if ((prev === "-" || prev === "_") && /[a-zA-Z]/.test(curr)) {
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
export function fuzzyMatch(
  query: string,
  text: string,
  opts: FuzzyOptions = {}
): FuzzyMatch | null {
  if (!query) {
    return null;
  }

  const caseSensitive = opts.caseSensitive ?? false;
  const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());
  const normalizedQuery = normalize(query);
  const normalizedText = normalize(text);

  const positions: number[] = [];
  let textIndex = 0;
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

  let score = 0;
  for (let i = 0; i < positions.length; i++) {
    score += BASE_HIT;
    if (i === 0) {
      // The first matched character always earns the first-char bonus. Its
      // boundary bonus (if any) is handled by the `isBoundary` check below, so
      // a leading camelCase/kebab match still scores `BONUS_BOUNDARY`.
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

  const from = positions[0];
  const to = positions[positions.length - 1] + 1;
  return {
    score,
    from,
    to,
    text: text.slice(from, to),
    positions
  };
}

/**
 * Find every non-overlapping fuzzy match in `doc`, in document order.
 *
 * From `start = 0`, `fuzzyMatch` is run against `doc.slice(start)`; when a match
 * is found it is recorded (shifted back to absolute offsets) and `start` is
 * advanced past the match, otherwise `start` advances by one. Returns `[]` when
 * `query` is empty or no match exists.
 */
export function findFuzzyMatches(
  doc: string,
  query: string,
  opts: FuzzyOptions = {}
): SearchMatch[] {
  const matches: SearchMatch[] = [];
  if (!query) {
    return matches;
  }

  let start = 0;
  while (start < doc.length) {
    const match = fuzzyMatch(query, doc.slice(start), opts);
    if (!match) {
      start += 1;
      continue;
    }
    matches.push({
      from: start + match.from,
      to: start + match.to,
      text: match.text
    });
    start = start + match.to;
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
  opts: FuzzyOptions = {}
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
