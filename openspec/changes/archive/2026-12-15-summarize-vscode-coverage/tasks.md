# Tasks

## 1. Discovery evidence

- [x] 1.1 Before implementation, record the full starting SHA from `git rev-parse HEAD` in the implementation worktree for use in 3.2. Verify the pinned archive and run `pnpm perf checker eager lazy large large-edit large-member` and `pnpm perf editor` serially. Keep timings outside version control.
- [x] 1.2 Carry the known specifier on unresolved issues from both discovery paths. Test two imports in one file, replacement and removal across snapshots, retained results, message compatibility and registry forwarding in eager and lazy modes.

## 2. Accepted coverage reporting

- [x] 2.1 Implement per-project comparison of discovery and template groups. Test initial silence, counts, same-count changes of import or file, partial and full recovery and independent projects. Assert exactly one normal update when only a range endpoint changes and silence for repeats, reordered issues and unrelated edits that leave the evidence unchanged.
- [x] 2.2 Require full project acceptance for scheduled and interactive publications. Test two documents with one stale version, both with changed issues and with an empty issue list. Assert no output or history change for either coverage source and compare the next accepted result with the last fully accepted one. Cover cancellation, failure, session replacement, eviction, project disposal and server restart.
- [x] 2.3 Replace per-issue normal output with group transitions. Verify verbose file, range and import details, absent evidence, existing performance fields and debug events. Check normal and metrics output for accidental specifiers or source content.
- [x] 2.4 Exercise repeated edits, a replaced missing import, recovery and live log-level changes in a real Extension Development Host. Assert Problems and underlying issues still update when output is suppressed. Document events, detail visibility and recovery in the extension README and check against the observed output.

## 3. Integration checks

- [x] 3.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with Native Preview and `pnpm exec openspec validate --all --strict`. Report failures and skips separately.
- [x] 3.2 Repeat the two performance commands from 1.1 and run `pnpm perf:compare --base <starting-sha> checker eager lazy large large-edit large-member` using the SHA recorded in 1.1, even if the implementation has been committed. Verify the reported base matches that SHA. Compare counters, latency and variability and investigate threshold crossings.
