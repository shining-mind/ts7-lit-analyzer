# Design

## Context

The declaration rule resolves a built-in constructor from configuration evidence, then reads the member type from the current TS7 snapshot. Its conversion helper skips nullish alternatives, stops on uncertainty or a compatible alternative, and reports only a known mismatch. The current array predicate misses tuples. The template assignment path already uses the checker independently.

## Goals / Non-Goals

Accept both tuple forms for `Array` without losing evidence for genuine errors. Preserve other converter decisions, option identity and host projections. Exclude readonly property declarations ([#114](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/114)), decoding JSON values, tuple inference and any changes to assignability or the discovery API.

## Decisions

- Compare TS7 array and tuple predicates for the same types in one snapshot. In the existing union loop, after uncertainty guards, accept a tuple for `Array` using TS7's type predicate. It needs no new lookup, parsing, structural guesses or remote call. A numeric index or a length alone is insufficient.
- Keep the predicate specific to `Array`. Reclassifying tuples for all modes could introduce unrelated `Object` mismatches. Leave non-tuples, custom converters, disabled attributes and unavailable evidence on their current paths.
- Exercise the original decorator example in CLI and VS Code. Use explicit typed values and equivalent TS7 writes to verify length, elements and mutability independently. Keep the existing playground's bad binding even when its declaration warning disappears.

## Risks / Trade-offs

- Treating every union as a single type could lose nullable or mixed cases. Cover matching and fully incompatible unions and uncertain evidence in both discovery modes.
- Acceptance here covers a converter family, with no promise about the runtime shape of parsed JSON. Record the pinned legacy comparison only for the measured fixture. Check affected workloads in a paired comparison against the pre-change commit.
