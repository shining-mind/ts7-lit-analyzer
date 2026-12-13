# Review: separate-snapshot-semantics

- Date: 2026-12-13
- Base: `c56fb98d2ad679f862295bcea23a66c2ceb8a19f`
- Result: **Pass after re-review — the original finding is resolved**

## Original finding — resolved

### High: A retained snapshot could be disposed while a captured semantic query was still using it

References:

- `packages/cem-analyzer-ts7/src/session/session.ts:632`
- `packages/cem-analyzer-ts7/src/session/session.ts:953`
- `packages/cem-analyzer-ts7/src/session/snapshot-retention.ts:15-21`
- `packages/cem-analyzer-ts7/test/snapshot-references.test.ts:282-305`
- `openspec/changes/separate-snapshot-semantics/specs/ts7-component-discovery/spec.md:62-74`

`isAssignable` and the other semantic operations capture the current `SnapshotSemantics`, but they do not acquire a lifetime lease on its native snapshot. An overlay update publishes the successor and immediately calls `SnapshotRetention.retain` for the predecessor. With `retentionBound: 0`, that call disposes the predecessor before the pending operation resumes. The same failure is possible with a nonzero bound when enough updates evict the captured snapshot.

I reproduced this on the implementation with an inline Node 26 probe against the built package:

1. Create an eager standalone session with `retentionBound: 0`.
2. Obtain an expression reference and a member write reference.
3. Delay the captured `state.semantics.isAssignable` before it calls the original checker operation.
4. Start `session.isAssignable`, wait until the delayed operation is entered, and complete an overlay update.
5. Release the delayed operation and await the public `session.isAssignable` promise.

Observed result:

```text
Error: api: client error: snapshot 1 not found
```

The same probe produces the same error on base commit `c56fb98`, so this is **pre-existing behavior, not a regression introduced by the collector split**. It nevertheless leaves the new `Isolation of in-flight semantic queries` requirement unimplemented. No cancellation was requested, and a raw native `snapshot not found` error is not the specified logical cancellation outcome.

The added regression test does not cover this case because it overrides the shared fixture with `retentionBound: 1` and performs only one update. The predecessor therefore remains alive until the comparison finishes.

**Recommended resolution:** introduce an operation-scoped snapshot lease or equivalent pending-work count. Retention and session disposal must not release native state while an operation that captured it is still running. Add regression coverage for `retentionBound: 0`, for eviction after multiple updates with a nonzero bound, and for new queries after the leased predecessor is finally released.

## Requirement review

| Requirement                                       | Result             | Evidence                                                                                                                                                                                                   |
| ------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collection-independent semantic queries           | Pass               | `SnapshotSemantics` owns expression indexing and checker queries; `snapshot-semantics.test.ts` constructs it without a collector, and `snapshot-references.test.ts` checks query order and accessor types. |
| Standalone discovery and opaque member references | Pass               | The public entry point and reference shape remain unchanged; standalone vanilla/Lit assignment coverage passes without analyzer-core.                                                                      |
| Successor eligibility by reference origin         | Pass               | Origins include owner, member, and role. Eager/lazy same-type tests cover both lookup orders, stale expressions, invalidated members, wrong kinds, concurrent reads, and single recollection.              |
| Isolation of in-flight semantic queries           | **Pass after fix** | Reader leases now defer eviction and shutdown disposal. Regression tests cover bounds 0/1, repeated eviction, multiple readers, cancellation, and shutdown.                                                |
| Existing registry and template behavior           | Pass               | Discovery, registry, template, packaging, and real VS Code Extension Development Host suites pass.                                                                                                         |
| Internal dependency boundary                      | Pass               | The transitive source test includes only neutral contracts, handles, and `SnapshotSemantics`; no CEM, discovery, framework, template, or core import was found.                                            |

The implementation otherwise matches the approved design: one service set is created for the final program, temporary programs receive no semantic service, collection and member resolution use narrow collaborators, and discovery retains successor eligibility decisions. No package, runtime dependency, public root export, binding migration, or batching change was introduced.

## Validation

All standard checks passed on the implementation:

- `git diff --check`
- `pnpm build`
- `pnpm typecheck`
- `pnpm lint` — 0 warnings and 0 errors
- `pnpm format:check`
- `pnpm test` — initially 168 engine tests, plus shared discovery and registry integration tests, packaging, legacy baselines, and the real VS Code Extension Development Host suite
- `pnpm exec openspec validate --all --strict` — 7 passed, 0 failed

At the initial review, the standard green suites did not cover the finding above; the explicit retention probe failed on both base and implementation. The follow-up section records the corrected behavior and final validation.

## Performance

Environment: Node `v26.12.1`, macOS arm64, Apple M4 Pro. I ran all seven `pnpm perf` scenarios serially on a clean base worktree and then on the implementation. The temporary base worktree was removed after the comparison.

| Scenario / primary metric        |       Base | Implementation | Change |
| -------------------------------- | ---------: | -------------: | -----: |
| `template` cold total            |  299.41 ms |      293.22 ms |  -2.1% |
| `edit` cold total                |  288.61 ms |      287.87 ms |  -0.3% |
| `eager` cold total               |  955.17 ms |      946.19 ms |  -0.9% |
| `lazy` cold total                |  370.30 ms |      359.27 ms |  -3.0% |
| `large` cold total               | 2945.87 ms |     2881.41 ms |  -2.2% |
| `large-edit` root-only median    | 1176.64 ms |     1131.48 ms |  -3.8% |
| `large-edit` with-imports median | 1158.30 ms |     1129.68 ms |  -2.5% |

Request counts remained stable: template first analysis 1532, eager collection 6614, lazy first scope 1356 and enrichment 2073, large analysis 23755, and large edits 9490/9491. The two edit operations changed from 287/327 to 286/326 requests. No cached-operation RPC guarantee regressed. Byte counters did not increase; their absolute values are not directly comparable because the base and implementation used different absolute worktree path lengths.

The first parser run raised `comment80` p95 from 0.2499 to 0.3735 ms, crossing the investigation threshold. I repeated `pnpm perf parser` on both revisions. The second run gave 0.2184 ms on base and 0.1833 ms on the implementation, so the initial increase was not sustained. No parser median crossed the combined investigation threshold.

## Re-review after the retention fix

### Resolution

`SnapshotRetention` now tracks active readers for each snapshot. Eviction marks a snapshot as retired but defers native disposal until its final reader finishes. Session shutdown stops new operations, waits for the mutation and initial-scope queues, and then waits for readers before closing the TS7 client.

The semantic read paths, eager collection, lazy enrichment, member queries, materialization, extraction, and binding adapters now run under these leases. Eager and lazy overlay mutations share ordered queue admission. Boolean binding resolution uses `Promise.allSettled` so one rejected operand cannot release the snapshot while its sibling is still running.

Relevant regression coverage in `snapshot-references.test.ts` now includes:

- pending comparisons at retention bounds 0 and 1, with enough updates to force eviction;
- no early disposal, exactly one dispose after release, and continued stale-reference rejection;
- two readers during lazy shutdown, including logical cancellation;
- shutdown during an eager overlay update;
- a failed boolean binding with another lookup still pending.

### Verification after the fix

- The original inline probe now returns `{"pendingResult":true}` at `retentionBound: 0` instead of `snapshot 1 not found`.
- Focused retention, cancellation, concurrency, and overlay-removal tests: **36 passed, 0 failed**.
- `git diff --check`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`: passed.
- `pnpm test`: passed, now including **172 engine tests**, shared integration suites, packaging, legacy baselines, and the real VS Code Extension Development Host suite.
- `pnpm exec openspec validate --all --strict`: **7 passed, 0 failed**.

### Performance after the fix

I repeated all seven `pnpm perf` scenarios on the corrected implementation and compared them with the same base measurements recorded above.

| Scenario / primary metric        |       Base | Fixed implementation | Change |
| -------------------------------- | ---------: | -------------------: | -----: |
| `template` cold total            |  299.41 ms |            279.23 ms |  -6.7% |
| `edit` cold total                |  288.61 ms |            279.63 ms |  -3.1% |
| `eager` cold total               |  955.17 ms |            931.42 ms |  -2.5% |
| `lazy` cold total                |  370.30 ms |            353.07 ms |  -4.7% |
| `large` cold total               | 2945.87 ms |           2802.12 ms |  -4.9% |
| `large-edit` root-only median    | 1176.64 ms |           1106.22 ms |  -6.0% |
| `large-edit` with-imports median | 1158.30 ms |           1096.09 ms |  -5.4% |

RPC counts remained stable, cached operations retained their zero-RPC guarantees, and byte counters did not grow. No parser or warm-query investigation threshold indicated a sustained regression.

### Final assessment

**Pass. No open review findings remain.** The original high-severity finding is resolved with implementation and regression evidence, and the change satisfies the reviewed discovery, registry, template, cancellation, retention, and packaging contracts.

## Process notes

- `tasks.md` now marks the implementation, verification, and review-follow-up tasks complete and maps the delta scenarios to engine suites.
- The unrelated untracked `.vscode/settings.json` was excluded from the review and left untouched.
- This review passes the implementation; archiving the OpenSpec change remains a separate action.
