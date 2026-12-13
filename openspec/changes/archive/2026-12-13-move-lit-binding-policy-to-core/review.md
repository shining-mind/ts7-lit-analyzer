# Review: move-lit-binding-policy-to-core

- Date: 2026-12-13
- Base: `85ba9d4a16dd25613f2c6ca3f47144dc70c18df4`
- Original review result: **Changes requested — one high-severity lifecycle finding**
- Implementation follow-up: **Fixed locally and regression-tested**. See [shutdown verification](#shutdown-verification).
- Re-review result: **Pass — no open findings remain**

## Original finding — resolved

### High: Embedded initialization was not drained before the owner closed the TS7 client

References:

- `packages/cem-analyzer-ts7/src/session/session.ts:265-270`
- `packages/cem-analyzer-ts7/src/session/session.ts:1061-1070`
- `packages/cem-analyzer-ts7/src/session/project-context.ts:175-186`
- `openspec/changes/move-lit-binding-policy-to-core/design.md:36`

`createEmbeddedDiscovery` attaches the session and runs `initialize`, but that initialization is not registered with either operation queue or another owner-tracked cold-builder lifetime. `ProjectContext.close` awaits discovery detachment, while `DiscoverySessionImpl.disposeWorker` waits only for the initial-scope and mutation queues and the initial-program cache. An eager initialization already inside `buildSnapshot` is therefore invisible to shutdown.

The owner can close the client while the initial snapshot is still being built. If construction subsequently succeeds, `initialize` can also call `context.commit` after closing has begun because neither that commit nor initialization participates in the closing protocol.

I reproduced this against the built implementation with an inline Node 26 probe:

1. Create an `API` and `ProjectContext`.
2. Wrap `client.createSnapshot` so the first call reports entry and then waits on a deferred promise before invoking the original method.
3. Start eager `createEmbeddedDiscovery`, wait for snapshot construction to be entered, and call `context.dispose()`.
4. Observe the client before releasing construction, then release it and await both promises.

Observed output:

```json
{"closeCallsBeforeRelease":1}
{"opening":"rejected","openingError":"Error: Client is closed","closing":"fulfilled","closeCalls":1}
```

Thus disposal fulfilled and closed the client before the outstanding initialization finished. This contradicts the design requirement to drain cold builders and close the shared client last. The existing failure-initialization test starts disposal only after initialization has rejected, so it does not cover this race.

**Recommended resolution:** register the whole initialization, including configuration reading and eager snapshot construction, in the owner's tracked lifetime. Disposal must wait for it, prevent late publication, and release any resulting native resources exactly once before closing the client. Add a regression test with deferred initialization that asserts no early `client.close`, no late commit, exactly-once cleanup, and a deliberate result for the pending creation promise. Cover the equivalent lazy initialization/configuration-read boundary as well.

## Requirement review

| Area                                      | Result                                                 | Evidence                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Self-managed and embedded discovery       | Pass except for the initialization/shutdown race above | `embedded.test.ts` compares explicit-root and consumer configurations in eager and lazy modes, checks detach/double disposal, native context identity, wrong kinds, foreign sessions, and failed rebuild cleanup.                                                                             |
| Final program and coordinated publication | Pass                                                   | Snapshot services are created only for the final program. Mutation tests cover both sides of commit, queued edits, overlay restoration, stale readers, and eviction at retention bounds 0 and 1.                                                                                              |
| Direct expression and member checks       | Pass                                                   | `BindingContext` uses the captured `SnapshotAccess`; property assignment calls the captured checker's `isTypeAssignableTo` with the member write type. Tests cover complete call/conditional expressions, project references, expansion, aliases, asymmetric accessors, and stale references. |
| Snapshot versus generation                | Pass                                                   | Analysis adopts its own enrichment view and publishes its generation. Competing refreshes before adoption/publication reject, completion validates nonempty and empty results, and earlier analysis objects remain immutable.                                                                 |
| Lit policy migration                      | Pass                                                   | The internal core implementation preserves the previous classification, static-value, boolean, and listener policies. Tests cover canonical and lookalike declarations, recursive/shared constraints, branch order, incomplete evidence, listener unions, and static markup.                  |
| Adapter removal and package boundaries    | Pass                                                   | Discovery/registry adapter lookups, strategy hooks, and engine binding exports are removed. Core compatibility aliases remain. Packed consumers exercise root and `./embedded` exports without a reverse engine dependency or native objects in host-facing declarations.                     |
| Host behavior                             | Pass for the existing editor scope                     | The real VS Code Extension Development Host test passes. This change does not claim to add template providers to the editor.                                                                                                                                                                  |
| Cold initialization during owner shutdown | **Pass after fix**                                     | Initialization now runs in the shared mutation queue. The original probe and eager/lazy regression tests confirm delayed client closure, no late commit, and exactly-once cleanup.                                                                                                            |

The rest of the reviewed implementation matches the approved proposal and accepted behavior. In particular, the core creates one client per registry session, discovery remains independently consumable, expression and member operands stay within one captured snapshot, and display text does not replace checker evidence.

## Validation

The following checks passed on the implementation:

- `git diff --check`
- `pnpm build`
- `pnpm typecheck`
- `pnpm lint` — 0 warnings and 0 errors
- `pnpm format:check`
- `pnpm test` — core and CLI smoke tests, 174 engine tests, shared discovery and registry integration suites, 48 template/legacy integration tests, packaging, 162 legacy baseline tests with 3 intentional skips, and the real VS Code Extension Development Host test
- `pnpm exec openspec validate --all --strict` — 7 passed, 0 failed

At the initial review, these green suites did not exercise the initialization/disposal interleaving described above; the separate probe supplied the failing evidence. The re-review section records the corrected behavior and final validation.

## Performance

Environment: Node `v26.12.1`, macOS arm64, Apple M4 Pro. I ran all seven `pnpm perf` scenarios serially on the implementation and on a clean detached worktree at base commit `85ba9d4`. The temporary base worktree was removed after the comparison. All functional benchmark assertions passed.

| Scenario / primary metric        |       Base | Implementation | Change |
| -------------------------------- | ---------: | -------------: | -----: |
| `template` cold total            |  279.10 ms |      278.06 ms |  -0.4% |
| `edit` cold total                |  281.11 ms |      276.04 ms |  -1.8% |
| `eager` cold total               |  930.83 ms |      913.43 ms |  -1.9% |
| `lazy` cold total                |  357.20 ms |      347.63 ms |  -2.7% |
| `large` cold total               | 2835.15 ms |     2796.23 ms |  -1.4% |
| `large-edit` root-only median    | 1145.86 ms |     1108.07 ms |  -3.3% |
| `large-edit` with-imports median | 1127.32 ms |     1088.70 ms |  -3.4% |

Request counts remained stable: template first analysis 1532, eager collection 6614, lazy first scope 1356 and enrichment 2073, large analysis 23755, and large edits 9490/9491. The two edit operations likewise remained at 286/326 requests. Cached operations retained their zero-RPC guarantees, source-fetch counts were stable, and byte counters did not increase. Absolute byte comparisons include different worktree path lengths and are secondary to the stable request and correctness evidence.

No cold/warm median or warm p95 crossed the documented investigation thresholds. Parser scaling remained consistent with the base, and no parser result required a repeat run.

## Process notes

- The unrelated untracked `.vscode/` content was excluded from the review and left untouched.
- No implementation or specification files were changed during review; this report is the only review artifact written.
- The lifecycle finding is now fixed and covered by regression evidence. Archiving the OpenSpec change remains a separate action after acceptance.

## Shutdown verification

Implementation follow-up, 2026-12-13. Both new regression tests reproduced early client closure against the reviewed build. The original reviewer findings above describe that build.

`DiscoverySessionImpl.initialize` now registers the entire open operation on the shared mutation queue before its first await. Shutdown marks discovery disposed immediately and waits for that queue. A pending configuration read finishes its existing cleanup. A completed eager candidate is released without publication if shutdown won the race. The pending factory rejects with a disposed-session error.

The two `owner shutdown drains` tests in `packages/cem-analyzer-ts7/test/embedded.test.ts` defer the first native request for eager program creation and lazy consumer configuration. Both verify zero late commits, one snapshot release before a single client close, and shared disposal on repeated calls.

`pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test` passed after the fix. All eight embedded tests passed. The full run passed 497 tests, including 176 engine tests and 23 Extension Development Host tests, with three existing upstream skips.

## Re-review after the lifecycle fix

### Reviewer verification

The implementation now registers the complete initialization in the shared mutation queue before its first await. Disposal marks the session disposed, waits for that queue, releases an eager candidate without committing it, and closes the client only afterward. This addresses both the observed eager race and the lazy configuration-read boundary.

I repeated the original inline probe against the corrected build. It now produces:

```json
{"closeCallsBeforeRelease":0}
{"opening":"rejected","openingError":"Error: Discovery session is disposed.","closing":"fulfilled","closeCalls":1}
```

The client therefore remains open until construction is released, the pending creation rejects deliberately without late publication, and disposal closes the client once. The new `owner shutdown drains` tests in `embedded.test.ts` independently cover eager program creation and lazy configuration reading, including event order `released → closed` and zero late commits.

The final reviewer validation passed:

- `git diff --check`
- `pnpm build`
- `pnpm typecheck`
- `pnpm lint` — 0 warnings and 0 errors
- `pnpm format:check`
- `pnpm test` — including 176 engine tests, packaging, legacy baselines, shared integration suites, and the real Extension Development Host tests
- `pnpm exec openspec validate --all --strict` — 7 passed, 0 failed

### Performance after the fix

I repeated all seven `pnpm perf` scenarios on the corrected implementation and compared them with the same base measurements recorded above. All functional assertions and cached-operation guarantees passed.

| Scenario / primary metric        |       Base | Fixed implementation | Change |
| -------------------------------- | ---------: | -------------------: | -----: |
| `template` cold total            |  279.10 ms |            285.90 ms |  +2.4% |
| `edit` cold total                |  281.11 ms |            296.07 ms |  +5.3% |
| `eager` cold total               |  930.83 ms |            913.17 ms |  -1.9% |
| `lazy` cold total                |  357.20 ms |            367.00 ms |  +2.7% |
| `large` cold total               | 2835.15 ms |           2899.54 ms |  +2.3% |
| `large-edit` root-only median    | 1145.86 ms |           1098.63 ms |  -4.1% |
| `large-edit` with-imports median | 1127.32 ms |           1107.32 ms |  -1.8% |

RPC and source-fetch counts remained stable, and byte counters did not increase. No median crossed the documented investigation thresholds.

The first fixed run raised `template` hover p95 from 0.0080 to 0.0100 ms and `lazy` repeated-member p95 from 0.2932 to 0.4448 ms. Following the performance guide, I repeated `pnpm perf template lazy` on both revisions. The repeat gave hover p95 of 0.0073 ms on base and 0.0079 ms on the fix, and repeated-member p95 of 0.3552 ms on base and 0.2818 ms on the fix. Neither increase was sustained; no further performance concern remains.

### Final assessment

**Pass. No open review findings remain.** The initialization/shutdown finding is resolved with implementation, regression tests, a successful original-probe rerun, and full validation. The reviewed change satisfies the discovery, registry, template-analysis, lifecycle, packaging, and performance requirements.
