import { describe, expect, it } from "vitest";
import {
  BASE_HIT,
  BONUS_BOUNDARY,
  BONUS_CONSECUTIVE,
  BONUS_FIRST_CHAR,
  findFuzzyMatches,
  fuzzyMatch,
  GAP_PENALTY,
  replaceAllFuzzyMatches
} from "../src/fuzzy";

describe("fuzzyMatch", () => {
  it("returns null for an empty query", () => {
    expect(fuzzyMatch("", "abc")).toBeNull();
  });

  it("returns null when the query is not a subsequence", () => {
    expect(fuzzyMatch("zx", "abc")).toBeNull();
  });

  it("matches a scattered subsequence (command palette style)", () => {
    const match = fuzzyMatch("cplt", "commandPalette");
    expect(match).not.toBeNull();
    expect(match!.positions).toEqual([0, 7, 9, 11]);
    expect(match!.from).toBe(0);
    expect(match!.to).toBe(12);
    expect(match!.text).toBe("commandPalet");
    expect(match!.score).toBeGreaterThan(BASE_HIT * 4);
  });

  it("is case-insensitive by default and honours caseSensitive", () => {
    // case-insensitive: "AB" is a subsequence of "a-b" (a, -, b) -> matched
    expect(fuzzyMatch("AB", "a-b")).not.toBeNull();
    // case-sensitive: 'A' cannot match 'a', so no match
    expect(fuzzyMatch("AB", "a-b", { caseSensitive: true })).toBeNull();
  });

  it("reports the matched character positions correctly", () => {
    const match = fuzzyMatch("abc", "aXbYc");
    expect(match!.positions).toEqual([0, 2, 4]);
    expect(match!.text).toBe("aXbYc");
  });

  it("scores consecutive hits higher than scattered hits (fixed constants)", () => {
    const consecutive = fuzzyMatch("co", "command");
    const scattered = fuzzyMatch("cm", "command");
    // "co": c0,o1 consecutive -> BONUS_CONSECUTIVE; "cm": c0,m2 gap
    expect(consecutive!.score).toBe(
      BASE_HIT + BONUS_FIRST_CHAR + BASE_HIT + BONUS_CONSECUTIVE
    );
    expect(scattered!.score).toBe(
      BASE_HIT + BONUS_FIRST_CHAR + BASE_HIT + 1 * GAP_PENALTY
    );
    expect(consecutive!.score).toBeGreaterThan(scattered!.score);
  });

  it("awards the boundary bonus on a word/camelCase/kebab start", () => {
    // camelCase boundary: "commandPalette" -> 'P' at index 7 is a boundary
    const match = fuzzyMatch("p", "commandPalette");
    expect(match!.positions).toEqual([7]);
    expect(match!.score).toBe(BASE_HIT + BONUS_FIRST_CHAR + BONUS_BOUNDARY);

    // kebab-case boundary: '-' followed by a letter
    const kebab = fuzzyMatch("b", "foo-bar");
    expect(kebab!.score).toBe(BASE_HIT + BONUS_FIRST_CHAR + BONUS_BOUNDARY);

    // plain interior letter (no boundary)
    const interior = fuzzyMatch("m", "command");
    expect(interior!.score).toBe(BASE_HIT + BONUS_FIRST_CHAR);
  });
});

describe("fuzzyMatch bestMatch", () => {
  it("returns null for an empty query", () => {
    expect(fuzzyMatch("", "abc", { bestMatch: true })).toBeNull();
  });

  it("returns null when the query is not a subsequence", () => {
    expect(fuzzyMatch("zx", "abc", { bestMatch: true })).toBeNull();
  });

  it("respects case sensitivity", () => {
    // case-insensitive: 'A'/'B' match 'a'/'-'/'b' in "a-b"
    expect(fuzzyMatch("AB", "a-b", { bestMatch: true })).not.toBeNull();
    // case-sensitive: 'A' cannot match 'a'
    expect(fuzzyMatch("AB", "a-b", { bestMatch: true, caseSensitive: true })).toBeNull();
  });

  it("picks the highest-scoring alignment rather than the leftmost", () => {
    // "a c a b": the leftmost 'a' (0) forces a wide gap to 'b' (6), whereas
    // the later 'a' (4) sits next to 'b' (6) with a boundary bonus — the DP
    // should prefer the latter.
    const leftmost = fuzzyMatch("ab", "a c a b");
    const best = fuzzyMatch("ab", "a c a b", { bestMatch: true });
    expect(leftmost!.positions).toEqual([0, 6]);
    expect(best!.positions).toEqual([4, 6]);
    expect(best!.score).toBeGreaterThan(leftmost!.score);
  });

  it("agrees with the leftmost match when the leftmost is already optimal", () => {
    const left = fuzzyMatch("co", "command");
    const best = fuzzyMatch("co", "command", { bestMatch: true });
    expect(best!.positions).toEqual(left!.positions);
    expect(best!.score).toBe(left!.score);
  });
});

describe("findFuzzyMatches", () => {
  it("returns an empty array for an empty query", () => {
    expect(findFuzzyMatches("alpha beta", "")).toEqual([]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(findFuzzyMatches("alpha beta", "zz")).toEqual([]);
  });

  it("returns non-overlapping, document-order matches", () => {
    const matches = findFuzzyMatches("ab cd ab", "ab");
    expect(matches).toEqual([
      { from: 0, to: 2, text: "ab" },
      { from: 6, to: 8, text: "ab" }
    ]);
  });

  it("is greedy and non-overlapping across repeated substrings", () => {
    const matches = findFuzzyMatches("aaaa", "aa");
    expect(matches).toEqual([
      { from: 0, to: 2, text: "aa" },
      { from: 2, to: 4, text: "aa" }
    ]);
  });

  it("respects case sensitivity", () => {
    // case-sensitive: only the lowercase 'a's match (positions 4, 6, 10)
    expect(findFuzzyMatches("Alpha alpha", "a", { caseSensitive: true })).toEqual([
      { from: 4, to: 5, text: "a" },
      { from: 6, to: 7, text: "a" },
      { from: 10, to: 11, text: "a" }
    ]);
    // uppercase query matches only the leading 'A' (position 0)
    expect(findFuzzyMatches("Alpha alpha", "A", { caseSensitive: true })).toEqual([
      { from: 0, to: 1, text: "A" }
    ]);
  });
});

describe("replaceAllFuzzyMatches", () => {
  it("replaces every fuzzy match and preserves unmatched text", () => {
    expect(replaceAllFuzzyMatches("cat scatter cat", "ct", "X")).toBe("X sXter X");
  });

  it("returns the original document when nothing matches", () => {
    expect(replaceAllFuzzyMatches("nothing", "zz", "X")).toBe("nothing");
  });

  it("returns the original document for an empty query", () => {
    expect(replaceAllFuzzyMatches("anything", "", "X")).toBe("anything");
  });

  it("does not treat the replacement as a new search target", () => {
    // "abab" -> two non-overlapping "ab" matches, each replaced once.
    expect(replaceAllFuzzyMatches("abab", "ab", "[x]")).toBe("[x][x]");
  });
});
