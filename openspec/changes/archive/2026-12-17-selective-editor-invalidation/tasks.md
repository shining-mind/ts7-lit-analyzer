# Tasks

## 1. Establish controls before runtime changes

- [x] 1.1 Orchestrator — record the starting SHA, branch, outstanding changes and pinned Native Preview archive. Confirm that the base contains #69, #70 and #49, including active deltas awaiting archival. Verify the isolated fixtures and current SDK selection.
- [x] 1.2 Agent — add repeatable independent and referenced A/B cases to the Native Preview fixtures, with a binding error, numeric binding and separate completion position. Record per-project analysis starts, actual template checks, accepted publications and Problems changes. Reproduce the baseline failures under both trigger policies without altering production code.
- [x] 1.3 Agent — edit and revert a contributor on disk without a tab. Use successive fresh canonical reads to distinguish server lag from a stale host view, releasing every lease. Repeat without probing or requesting providers. Document commands, observations and bounded completion conditions, then hand the fixtures to the orchestrator.
- [x] 1.4 Orchestrator — run the controls, `pnpm perf editor editor-discovery` and `pnpm perf:compare --base <starting-sha> --pairs 2 template` serially without competing jobs. Save per-project counts, timings, variation, transfers and resource observations outside version control before releasing implementation.

## 2. Establish evidence on the server project

- [x] 2.1 Expose committed, host-neutral program input evidence in the core server API and document its lifetime. Test independent configured projects, shared roots, declaration and registration sources, references, aliases, inferred ownership and incomplete evidence in the server suite.
- [x] 2.2 Publish evidence with the corresponding canonical successor. Verify that a cancelled or rejected candidate cannot change it, that a committed successor replaces it and that reuse of identifiers across owners cannot transfer it.
- [x] 2.3 Extend synchronized acquisition to check external text and absence alongside existing required and tracked sources. Test stale, missing, removed, replaced and legitimately excluded sources, BOM handling, final contributor validation, bounded retries, cancellation and candidate disposal. Verify no server buffer writes.

## 3. Scope scheduling and acceptance

- [x] 3.1 Classify tracked changes against all residents, including inputs with no template association. With coordinator tests verify zero work in independent A, affected A and B with unrelated C, shared membership, ambient inputs, indirect registrations and conservative fallback when configuration or ownership changes.
- [x] 3.2 Scope deferred work and invalidation to affected runtimes. With controlled timers verify debounce, maximum wait, admission while due, interval and trigger changes, independent pending work, save, close, discard and multiple deferred contributors. Confirm providers cannot flush deferred edits.
- [x] 3.3 Keep all tracked inputs for synchronization and guard acceptance using relevant changes through final provider return. Pause association, refresh, checks, enrichment and output separately. Test late success, failure and cancellation, same-version reopen, reassociation, unchanged consumer versions and preservation of newer Problems and complete coverage history.
- [x] 3.4 Run independent and referenced edit and reversal cases in the isolated Extension Development Host under both policies. Assert continuous independent Problems, eligible dependent diagnostics, hover, completion detail, definition and per-project counts. Update the extension README with the verified trigger behavior.

## 4. Refresh contributors without tabs

- [x] 4.1 Route source, declaration and configuration changes to relevant residents. Test shared watcher ownership, registration changes without imports, inherited configurations, project references, resolution changes, global declarations, creation, deletion and atomic replacement. Demonstrate that unrelated background models cause no work.
- [x] 4.2 Order and coalesce disk events with editor transitions. Test reversed reads, repeated notifications for one save, dirty buffer precedence, pending deferred changes, discard, read failures, lag exhaustion and recovery. Confirm a stale read cannot clear a newer publication.
- [x] 4.3 Exercise eviction, reactivation, server replacement and deactivation while events or retries are pending. Verify subscription cleanup, no background resurrection, the residency bound and reconciliation of current disk and tracked inputs on return.
- [x] 4.4 Run the disk cases from 1.3 in both trigger modes in a real host. Verify automatic Problems changes before asking for hover and completion, no new template roots, correct reversal and no stale publication. Document observed SDK behavior, watcher coverage, failure reporting and recovery.

## 5. Integration and measurement

- [x] 5.1 Agent — run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm exec openspec validate --all --strict` and `pnpm test` with pinned Native Preview. Confirm isolated host, installed VSIX and CLI parity ran. Report failures and skips and return the idle worktree.
- [x] 5.2 Orchestrator — repeat the controls from 1.4 with the same fixtures, then run `pnpm perf:compare --base <starting-sha> template edit large`. Verify the SHA and compare independent and dependent starts, checks and publications separately from synchronization attempts. Report variation, counters, transfers and resource limits outside version control. Repeat and investigate threshold crossings before acceptance.

## 6. Implementation review

- [x] 6.1 Reproduce the missed creation from review finding 1 with two residents. Revalidate structural events independently for each resident and verify in the Extension Development Host that a new registration already listed by another project refreshes Problems and hover without editing the consumer. Preserve independent edit counts.

The base at `9d1d86a` missed the creation. Before the fix, the controlled scheduler and the Native Preview fixture both kept the consumer current after delivery of the creation event. The scheduler now invalidates it. The server test rejects a lagging root list while allowing an unrelated path. The real host verifies automatic Problems and hover updates on creation and deletion with the original consumer version.

## Workflow follow-up

- Keep production batch adoption and cross-file warm provider caching in [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8). Reuse the independent, referenced and disk-edit controls there.
