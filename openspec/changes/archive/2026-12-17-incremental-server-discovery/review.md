# Review: incremental-server-discovery

- Date: 2026-12-16
- Base: `6b14932`
- Issue: [#70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70)
- Specification review: **Pass — no open findings**
- Implementation review: **Pass — no open findings**

## Specification review

Reviewed the proposal, design, tasks and all three deltas against issue #70, the accepted `ts7-component-discovery`, `component-registry` and `editor-host-orchestration` requirements, the archived scheduling change, and the legacy parity baseline.

The requirements preserve the existing user-visible and legacy-facing contracts. This is an incremental-reuse and lifecycle change; no intentional legacy behavior deviation is proposed or required. The deltas make Native Preview authoritative for source and membership, retain final contributor validation and publication guards, require safe fallback when reuse evidence is insufficient, and keep semantic references scoped to eligible successors. The ordinary scope-extension and template-edit scenarios have explicit structural-reuse and work-counter acceptance criteria.

The design also preserves package and ownership boundaries: discovery owns evidence reuse, core owns the transactional registry refresh, and VS Code owns scheduling and publication. Existing cancellation, reader-drain, independent-open, residency and reconnect requirements remain in force.

Validation passed:

```text
pnpm exec openspec validate incremental-server-discovery --strict
Change 'incremental-server-discovery' is valid
```

No specification findings are open. Implementation review verifies the claims in the already checked tasks rather than treating them as evidence by themselves.

## Implementation findings

### High, resolved: A missing tracked contributor becomes unrelated when its evidence disappears from the successor

References:

- `packages/analyzer-core/src/server/synchronization.ts:5-18`
- `packages/analyzer-core/src/server/synchronization.ts:30-39`
- `packages/analyzer-core/src/server/connection.ts:170-179`
- `openspec/changes/incremental-server-discovery/specs/editor-host-orchestration/spec.md:38-42`

`validateSources` decides whether an absent expected file is unrelated solely from `requiredFiles(scope, result)` on the candidate result. If a previously contributing referenced source is absent from the candidate program, fresh discovery naturally drops its declaration and registration evidence. The final check then no longer identifies that file as required and permits its absence. The candidate commits instead of reporting `ServerSynchronizationError`, violating the missing-contributor scenario and replacing the last complete view with a result that lacks the component.

I reproduced this through the public core server API with real TS7 programs. The initial app imported a referenced `counter.ts` and the registry contained `x-counter`. I then removed `counter.ts` from the successor's filesystem while retaining its expected editor text. `refreshProject` fulfilled and committed:

```json
{"committed": true, "previousCounter": true, "currentCounter": false}
```

The focused test at `packages/analyzer-core/test/server.test.ts:299-351` covers stale text for a contributor still present in the successor, but not this missing-on-final-validation case. The old host had a related evidence-derived check, so this is a carried-forward gap rather than a reuse regression; the new explicit contributor requirement remains unmet.

**Recommended resolution:** preserve contributor requirements independently of the successor's remaining component records. Carry forward relevant previous contributor identities and include discovery/graph evidence for referenced, superclass, global and restored inputs, then validate those requirements again before commit without rejecting genuinely unrelated absent tabs. Add a regression using the sequence above and assert rejection, exactly one candidate lease release, unchanged committed view/generation/scope, and a successful retry after the referenced source is restored. Include a global-augmentation case and retain the existing unrelated-absent-file control.

## Known follow-ups

### Medium, tracked in #76: The first scope extension rereads standard-library sources and makes opening B slower

This is a known issue explicitly deferred to [#76](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/76), including its `lib.*.d.ts` AST-transfer cause and acceptance criteria. It is retained here as review evidence, not as a merge blocker for #70.

References:

- `packages/cem-analyzer-ts7/src/session/supplied.ts:74-100`
- `openspec/changes/incremental-server-discovery/design.md:48-53`
- `openspec/changes/incremental-server-discovery/tasks.md:32`

`changedInputs` visits the union of every old and new program file and requests both `getSourceFile` operations plus metadata for files present in both programs. On the first refresh this materializes predecessor sources that cold scoped discovery never needed. The resulting transfer cost outweighs the saved class collection in the change's primary A → A+B editor scenario.

I ran the same new driver on the clean base and implementation, then repeated the comparison in reverse order. Each series used five fresh VS Code profiles plus a separate instrumented profile, VS Code 1.140.0, Native Preview 1.0.2 and TypeScript 7.1.0-beta:

| Series                    | Base `openB` median | Implementation `openB` median |              Change |
| ------------------------- | ------------------: | ----------------------------: | ------------------: |
| Implementation, then base |          113.786 ms |                    181.258 ms | +67.472 ms / +59.3% |
| Base, then implementation |          123.719 ms |                    178.291 ms | +54.572 ms / +44.1% |

The instrumented `openB` counters were deterministic and show both the intended structural reuse and its transfer cost:

| Counter                 |      Base | Implementation |
| ----------------------- | --------: | -------------: |
| Reused enriched records |         0 |              2 |
| Reused project edges    |         0 |             21 |
| Full index passes       |         2 |              0 |
| Recollections           |         2 |              0 |
| Resolution checks       |        42 |             21 |
| Request batches         |       184 |            110 |
| Bytes received          | 2,772,910 |     19,067,671 |
| Source files fetched    |        28 |            199 |

The regression crosses the documented 15%-and-5-ms investigation threshold in both orders. `editA` improved from 189.587/191.377 ms to 166.612/166.704 ms, with three reused records, 21 reused edges and no index pass or recollection, but that does not remove the opening-B regression. Shared Extension Host memory also remained higher after close in these instrumented runs; the harness cannot attribute that difference to retained project state, so I do not claim a leak from it.

**Follow-up direction for #76:** avoid materializing the predecessor's standard-library ASTs on the first refresh while retaining the complete checker library environment. Use supported canonical evidence where possible and a safe rebuild for uncertainty; a matching path, project ID or `isDefaultLibrary` flag alone is insufficient. Repeat the paired editor measurement and keep predecessor and successor source transfers visible so lower request and recollection counts cannot hide the transfer cost. Issue #76 already records the distinct-file, duplicate-transfer, library-setting and semantic regression coverage required for that work.

## Validation

Passed on the reviewed implementation:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` — 10 items passed.
- Focused `node --test packages/cem-analyzer-ts7/test/supplied.test.ts packages/analyzer-core/test/server.test.ts tests/performance/editor-discovery.test.mjs` — 23 tests passed.
- Full `pnpm test` with the verified pinned Native Preview archive — 200 engine tests, 8 shared discovery tests, 12 registry tests, baseline and CLI/VS Code parity, packaging and the installed VSIX, and real Extension Development Host scenarios passed. The real resident-discovery scenario preserved record identity, current Problems and hover across A → A+B → edit A → close B → reopen B. The legacy baseline retained its three established skips.
- `pnpm perf:compare --base 6b14932c3f7fa5f0b1976c8581c6c0a953e171d7 checker eager lazy template edit large large-edit large-member` — six alternating pairs per scenario; no sustained median, RPC, byte or source-fetch regression in these spawned scenarios. An initial eager cached-collection p95 investigation signal did not reproduce on a dedicated six-pair rerun and remained at microsecond scale with zero RPC.
- Two serial `editor-discovery` comparisons against a clean base worktree using the identical new driver confirmed the structural reuse and the separately tracked #76 transfer regression described above. The temporary base worktree and all temporary probe files were removed; no timing output was added to version control.

## Re-review after the synchronization fix

### Missing contributor — resolved

`createSourceValidator` now retains requirements across preflight and final validation instead of rebuilding them only from the successor's records (`packages/analyzer-core/src/server/synchronization.ts:33-83`). It receives the predecessor project from the canonical base and preserves previous configured roots when root selection is unchanged. Discovery additionally reports required current graph files and previous targets behind imports that remain unresolved (`packages/cem-analyzer-ts7/src/graph/module-graph.ts:515-542`, `packages/cem-analyzer-ts7/src/session/session.ts`). Removed and successfully redirected imports therefore need not retain their old targets.

The new real-TS7 regressions cover the original referenced registration case, an inherited base, a global augmentation, and a tracked transitive target behind an untracked barrel. Each rejects with `ServerSynchronizationError`, releases the candidate once, preserves the committed view, generation and scope, and succeeds after restoring the source. A separate unchanged-include test covers glob root loss. Controls permit an unrelated absent tab, intentional last-import removal and an explicit root-selection change.

Independent verification passed:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` — 10 items passed.
- Focused server, supplied-discovery and counter suites — 29 tests passed.
- Full `pnpm test` with the verified pinned Native Preview archive, including discovery, registry, baseline, packaging, installed VSIX, real Extension Development Host and CLI/Problems parity. The three established legacy skips remained skipped.
- A repeated real-host `editor-discovery` run retained the previous structural counters: two reused enriched records and 21 reused edges on `openB`, three reused records and 21 reused edges on `editA`, no new index pass or recollection, and one source fetch on `editA`. Median times were 167.405 ms for `openA`, 172.567 ms for `openB` and 169.447 ms for `editA`. The known standard-library transfer totals remain in #76 and did not change materially.

## Verdict

**Pass. No open review findings remain.** The high-severity synchronization finding has a fix and regression coverage, specification review passes, and the measured standard-library performance issue remains explicitly tracked in #76 rather than blocking this change. The reviewer changed only this report and the independent-verification note in `tasks.md`.
