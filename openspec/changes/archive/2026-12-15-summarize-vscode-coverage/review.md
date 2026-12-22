# Implementation review

Status: accepted.

Base: `7180c5d51e1a3e6becf67b956c1273a4cda5018a`

Issue: [#61](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/61)

## Findings

No open implementation findings.

## Verified behavior

- Eager and lazy discovery retain structured importer and module-specifier evidence across replacements and removals without changing issue messages, ordering, multiplicity, or retained results.
- Coverage signatures include the issue code, affected file, supplied range, and unresolved specifier with multiplicity. Reordered issues and unrelated edits stay quiet; same-count evidence changes and range movement produce one group transition, and recovery is reported once.
- Scheduled and interactive publications update discovery and template history only after the complete publication passes all document-version checks. Changed and empty rejected candidates leave both histories untouched. Ordinary session replacement preserves history, while full release, eviction, disposal, and server replacement clear it.
- Normal summaries contain only project identity, source, code, and count. Dedicated verbose/debug detail events expose file paths, ranges, and unresolved specifiers without messages, source bodies, or ASTs. Live level changes re-emit existing details without duplicating normal summaries or enabling instrumentation in normal mode.
- Problems, underlying issue lists, CLI output, timing/resource events, and debug rejection information remain intact. The real-host scenario covers replaced imports, repeated edits, recovery, log-level changes, and server restart.

## Validation performed

- Passed `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` (10 items).
- Passed full `pnpm test` with the verified pinned Native Preview archive, including discovery, registry, packaging, the real Extension Development Host coverage scenarios, and CLI/Problems parity. The three established legacy skips remained skipped.
- Passed `pnpm perf:compare --base 7180c5d51e1a3e6becf67b956c1273a4cda5018a checker eager lazy large large-edit large-member`. Six alternating pairs per scenario showed no threshold crossing or sustained RPC, byte, source-fetch, median-latency, or p95 regression.
- Ran the editor benchmark against clean base worktrees and the implementation. Launch, edit, warm medians, and counters remained comparable; request count and source fetches stayed at 1,791 and 242. A definition-p95 investigation signal was examined with repeated and raw-sample runs. Raw samples showed isolated Extension Host outliers across hover, definition, and completion rather than a uniform per-call slowdown; the definition median in the raw comparison changed only from 0.519 to 0.546 ms. No sustained workload or counter regression was found.

No implementation or specification files were changed during review; this report is the only review artifact written.
