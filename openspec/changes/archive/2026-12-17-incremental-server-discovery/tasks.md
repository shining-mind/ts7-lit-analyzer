# Tasks

## 1. Establish the baseline and server evidence

- [x] 1.1 Before editing, record the implementation checkout's full starting SHA with `git rev-parse HEAD`. Verify the pinned Native Preview archive and fixture setup. Run `pnpm perf checker eager lazy template edit large large-edit large-member` and `pnpm perf editor` serially. Keep measurements outside version control.
- [x] 1.2 Add a repeatable editor measurement with A using a button and an input and B using the same button and a table. Include an unopened registration. Before runtime changes measure cold A, opening B and editing only a binding in A. Track component record identity, reused and recollected counts, indexing work, resolution checks, source transfers, latency and memory. Document and run the same driver against both revisions, with measurement-only instrumentation separate from timing.
- [x] 1.3 Exercise canonical reads with and without a live response base on the pinned pipe. Compare membership, text, resolution, source requests and disposal across a no-op, an edit, an unopened dependency update visible to TS7 and a removed import. Document the SDK and observed limits. Use the independent read if the optimization cannot be verified.

## 2. Carry discovery evidence into a supplied successor

- [x] 2.1 Add an owner-only transition for supplied lazy programs. Derive changed inputs from canonical program evidence and validate resolution separately. Test configuration changes, global declarations, an unchanged importer redirected between two existing targets, a repaired missing import and a removed ambient declaration against fresh discovery.
- [x] 2.2 Stage scoped and project-wide graph updates and registration facts without mutating the committed state. Verify A → A+B and a template-only edit reuse edges and record objects with no full indexing pass or repeat class collection. Verify a changed source offset cannot retain stale ranges.
- [x] 2.3 Invalidate affected records and preserve independent ones across base edits, cross-file registration additions, moves, redirects and removal, referenced source edits and loss of the last dependency path. Compare normalized records, issues, provenance, lookup results and queried types with cold discovery under the same inputs and enrichment requests. Force an uncertain case and assert safe fallback.
- [x] 2.4 Reuse only eligible lazy member origins. Test read, write and signature resolution on the new checker without eager lookup, including two records with the same original type, repeated successors and rejection of invalidated, foreign and expression references. Keep standalone and spawned eager and lazy regressions green.

## 3. Refresh the server registry atomically

- [x] 3.1 Implement the connection-owned acquisition and refresh path with preflight and final contributor validation for initial and subsequent programs. In core server tests verify lag rejects a required consumer before graph work, a contributor discovered later blocks commit on mismatch, and an unrelated absent file is permitted.
- [x] 3.2 Commit the active context, discovery result, scope and generation together. Pause during refresh, enrichment and cancellation. Verify readers see complete pairs, rejected candidates leave the prior state and eligibility intact, late cancellation cannot undo commit and a retry succeeds.
- [x] 3.3 Test exact lease release during failure, replacement with a pending reader, repeated refresh, independent opens, disposal and disconnect. Verify the prior check cannot publish, the live client survives a single project close and foreign or reconnected sessions cannot reuse prior state.
- [x] 3.4 Update `docs/component-registry.md` and `docs/architecture.md` to describe initial acquisition, refresh, fallback, ownership and current limits. Verify the documented API against compiled public exports and preserve existing one-shot usage.

## 4. Integrate with VS Code

- [x] 4.1 Retain the resident server project across eligible reconciliations. Keep bounded retries, the full tracked input set, final view checks and publication guards. Test lag, persistent mismatch, a superseding edit between commit and publication, and rejection without a coverage history change.
- [x] 4.2 In the real Extension Development Host check record identity on A → A+B → edit A → close B → reopen B. Verify the latest Problems and hover, absence of closed-file template results, retained component metadata, and correct behavior when a document version repeats.
- [x] 4.3 Exercise unsaved changes in a referenced project, save and discard under both triggers, configured and inferred routing, changed association, eviction at the residency limit and server restart. Verify isolation, cleanup and current results. Update the extension README to match observed behavior.

## 5. Integration and performance checks

- [x] 5.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with Native Preview and `pnpm exec openspec validate --all --strict`. Verify the pipe, development host, installed extension and CLI parity ran. Report failures and skips separately.
- [x] 5.2 Repeat 1.1 and 1.2 serially. Run `pnpm perf:compare --base <starting-sha> checker eager lazy template edit large large-edit large-member` using the full SHA recorded in 1.1 and verify the reported base. Report paired deltas, variability, work counters and memory limits. Investigate threshold crossings. Report same-project reuse separately from cold indexing and TS7 program costs.

## 6. Review against the scheduling changes

- [x] 6.1 Integrate #69's shared fixture and scheduler scenarios with resident refresh. Check due work, interval changes, provider promotion, lag, restart and record identity together in the development host.
- [x] 6.2 Fix the observed stale logging setting on a reused registry. Verify normal → verbose → normal updates the module-resolution fallback counter on one project, an omitted option preserves the last committed setting and a rejected refresh cannot change it.

## 7. Implementation review

- [x] 7.1 Reject a missing tracked or restored contributor even when the candidate loses its component evidence. Cover a referenced registration, an inherited base and a global augmentation, one candidate release, unchanged committed view, generation and scope, and a successful retry. Allow unrelated absent tabs and intentional removal of the last import.
- [x] 7.2 Independently re-review the synchronization fix and record the result in `review.md`. Verify the original and control scenarios, 29 focused tests, static checks, strict OpenSpec validation, the full Native Preview suite and unchanged editor-reuse counters.

The [implementation finding](./review.md#implementation-findings) also applies to the host check at `6b14932`. The [server tests](../../../packages/analyzer-core/test/server.test.ts) reproduce the failure with real TS7 programs. The fix preserves preflight requirements and checks the previous targets of unresolved imports, including transitive dependencies. It also checks configured roots when a global file disappears from a glob. The controls cover a changed root selection and a removed import with an unrelated unresolved import. The focused suites and full Native Preview test run passed. Independent re-review confirmed the resolution and left no open findings.
