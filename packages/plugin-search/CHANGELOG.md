# Changelog

All notable changes to `@floatboat/nexus-plugin-search` are documented here.
This project adheres to [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the repository's semantic versioning policy.

## [Unreleased]

### Added

- **Fuzzy / subsequence matching** (`feat(search): add fuzzy matching mode`).
  - New dependency-free module `src/fuzzy.ts` exporting `fuzzyMatch`,
    `findFuzzyMatches`, and `replaceAllFuzzyMatches`, plus the fixed scoring
    constants (`BASE_HIT`, `BONUS_CONSECUTIVE`, `BONUS_BOUNDARY`,
    `BONUS_FIRST_CHAR`, `GAP_PENALTY`). All three functions are re-exported from
    the package entry for host reuse (e.g. command palettes).
  - `SearchOptions.fuzzy` opt-in flag; `findSearchMatches` / `replaceAllMatches`
    delegate to the fuzzy module when `fuzzy` is truthy and `regexp` is falsy.
    The three modes are mutually exclusive (fuzzy priority); behaviour is
    unchanged when `fuzzy` is unset.
  - **Fuzzy** toggle in `NexusSearchPanel` (i18n key `fuzzy`, default label
    `"Fuzzy"`), reusing the existing label system.
  - `FuzzySearchHighlighter` (ViewPlugin) reusing `getCssHighlightSupport()` and
    the `TableSearchHighlighter` `::highlight` registry/style pattern, with
    graceful degradation when CSS highlights are unsupported.
  - Fuzzy-aware **Next** / **Previous** navigation (wraps at boundaries) and
    **Select all** (multi-range selection) over fuzzy matches.
