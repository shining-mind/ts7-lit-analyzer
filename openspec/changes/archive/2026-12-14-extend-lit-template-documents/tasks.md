# Tasks

## 1. Language selection

- [x] 1.1 Run `pnpm perf` before runtime edits and keep the baseline in the session. Capture current HTML, static and editor fixture expectations for comparison.
- [x] 1.2 Add session-local exact `htmlTemplateTags` and `cssTemplateTags` with documented precedence. Test simple and dotted names, case, shadowing, duplicates, invalid syntax, conflicts, conflicting canonical imports, unrelated names and isolation between sessions.
- [x] 1.3 Verify canonical CSS tag evidence against the installed Lit dependency. Add real TS7 integration tests for direct, renamed, namespace and re-exported tags and local lookalikes. Keep existing HTML and static identity coverage passing.

## 2. Virtual CSS and source coordinates

- [x] 2.1 Separate shared segment mapping from HTML-only marker preparation. Add multiline expression range tests for HTML and CSS in both directions, including CRLF, astral characters, escapes, adjacent markers, empty segments and nested templates.
- [x] 2.2 Publish immutable CSS tag documents alongside the existing HTML array and document both result shapes. Compare positive and negative fixtures with pinned Lit semantics and legacy substitutions. Verify no HTML verdicts or enrichment from CSS text.
- [x] 2.3 Extract trustworthy style bodies and compose their source mappings. Test multiple and nested elements, mixed case, quoted attributes, false closing suffixes, non-CSS declarations, comments, raw text, style attributes and incomplete boundaries. Check subsequent HTML binding ranges.
- [x] 2.4 Verify cancellation, reuse and source shifts for CSS and HTML documents in eager and lazy sessions. Assert JSON-safe output, bounded retention and no duplicate issues for the same fact.

## 3. Static HTML names

- [x] 3.1 Resolve canonical direct and local constant literals on the captured checker. Separate the existing positive literal case in `tests/template-analysis-integration.test.ts` from genuine uncertainty. Verify original expression indexes, diagnostics and property feature ranges. Compare `.readOnly` and `?is-read-only` on proven and directly written tags, including the absence of a fallback `readonly` alias.
- [x] 3.2 Keep unresolved substitutions opaque. Add negative tests for ambiguous subclass fields, mutable values, ordinary strings, lookalikes, unsafe text, mismatches and raw-text transitions. Verify independent nested templates remain usable.
- [x] 3.3 Test changes to a same-length initializer outside the template, restoration and superseded requests. Confirm the current target changes even when offsets do not. Document the exact supported subset in the README and parity matrix.

## 4. Reverse edits

- [x] 4.1 Add a documented core edit projection API with revision and ownership validation. Test exact replacements, insertions and deletions plus foreign, stale, cancelled and superseded requests. Analyze A then B and verify that a safe edit still maps to A when the view is unchanged. Repeat with lazy enrichment in B that advances the generation within the same snapshot and verify rejection of A's earlier result.
- [x] 4.2 Reject unsafe batches atomically. Cover invalid coordinates, overlaps, escapes, surrogate pairs, CRLF, synthetic boundaries, protected names and markers, and combined edits that create interpolation or style delimiters.
- [x] 4.3 Apply representative formatting and correction edits to HTML, nested templates, CSS and style bodies in fixtures. Reanalyze and compare original raw expressions, nesting, static text outside the changes and updated UTF-16 ranges. Record the limits for future providers.

## 5. Editor recovery and integration

- [x] 5.1 Exercise invalid, incomplete and rapidly repaired templates in the real native-preview host. Check Problems, hover, completion replacement and preserved expressions with `pnpm --filter ts7-lit-extension test:providers`. Document verified editor behavior separately from future formatting support.
- [x] 5.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with the pinned VSIX and `pnpm exec openspec validate --all --strict`. Compare the diff with #3 and the modified and preserved scenarios.
- [x] 5.3 Repeat `pnpm perf` on the same fixtures, compare parser growth, template and large-project latency and counters, and investigate sustained regressions per the local instructions.
