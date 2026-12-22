# Review: batch-template-analysis

- Date: 2026-12-16
- Base: `6ea6f35ee52ab1d86a7ded07e95b41011f0b7d58`
- Issue: [#49](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/49)
- Specification review: **Pass — no open findings**
- Implementation review: **Pass — no open findings**

## Specification review

Reviewed the proposal, design, tasks and both deltas against issue #49, the accepted `lit-template-analysis` and `cli-diagnostics` requirements, the legacy parity baseline and the integrated #70 server lifecycle.

The requirements preserve single-file diagnostics, issues, attribution, ranges, report ordering and exit statuses. They add batch admission, bounded preparation and checking, one final generation, cancellation, supersession and atomic publication without changing rule decisions or host selection policy. The editor remains a direct core-API verification target; production editor adoption correctly remains with #8. No intentional legacy behavior deviation is proposed or required.

Validation passed:

```text
pnpm exec openspec validate batch-template-analysis --strict
Change 'batch-template-analysis' is valid
```

No specification findings are open.

## Implementation review

No correctness, security or performance findings are open.

The implementation matches the reviewed contracts:

- `packages/analyzer-core/src/template/analysis.ts` captures and deduplicates the selection, admits all inputs before extraction, prepares files in groups of four, combines lazy requirements across every group, enriches once and checks each distinct file against the adopted final view. Results retain caller order and duplicate identity. Publication of documents, result identity and `current()` occurs only after the final synchronous freshness check.
- `packages/analyzer-core/src/template/binding-context.ts` retains only same-file, same-snapshot static expression lookups across enrichment. Separate file contexts prevent equal source offsets from sharing expressions.
- `packages/analyzer-core/src/template/documents.ts` keeps pending document entries local to each batch and commits them only on successful publication.
- `packages/cem-analyzer-ts7/src/session/operations.ts` and `session/session.ts` carry the expected generation through server and spawned enrichment, rejecting a queued loser even when a competing operation already enriched the same IDs. Completion uses the same guard.
- `packages/cem-analyzer-ts7/src/semantics/declaration.ts` shares only an in-flight source transfer per declaration path within one collector. Each symbol still resolves its own declaration, failed reads are evicted and no native object crosses a snapshot boundary.
- `packages/analyzer-cli/src/analysis.ts` submits the validated selection once and preserves report flattening, issue filename fallback and `finally` disposal. A failed batch cannot emit a completed report.

The regression tests exercise duplicate and empty inputs, ineligible late inputs, files without templates, declaration diagnostics, CSS and suppression, cross-group requirements, equal offsets, out-of-order completion, repeated analysis, edit projection, cancellation, sibling failure, same-snapshot enrichment, snapshot replacement, disposal and retry. Server tests cover competing enrichment for both batch analysis and completion. CLI tests compare all formats and statuses against sequential controls, including CRLF, non-BMP text and late failure.

## Validation

Passed on the reviewed implementation:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` — 11 items passed.
- Focused `node --test packages/analyzer-core/test/batch.test.ts packages/analyzer-core/test/server.test.ts packages/analyzer-cli/test/project.test.ts packages/cem-analyzer-ts7/test/collection-batching.test.ts tests/performance/batch.test.mjs tests/template-analysis-integration.test.ts` — 116 tests passed.
- Full `pnpm test` with the pinned Native Preview archive — smoke, discovery, registry, baseline, packaging, installed VSIX, real Extension Development Host and CLI/VS Code parity passed. The legacy baseline retained its three established skips: 162 passed, 3 skipped.
- `node packages/vscode-extension/fixtures/native-preview/batch-run.mjs --verify` with Native Preview 1.0.2 and TypeScript 7.1.0-beta — sequential initial rule order was A, B, C, D, A, B, C; batch checked A, B, C, D once on one generation. After refresh both paths checked each file once on the new generation. Result parity, record identity, cancellation and refresh during analysis passed.

## Performance verification

Ran the paired comparison against the recorded base with six alternating pairs per scenario:

```text
pnpm perf:compare --base 6ea6f35ee52ab1d86a7ded07e95b41011f0b7d58 template edit large
```

No sustained median, p95, RPC, byte or source-fetch regression crossed the investigation thresholds. Notable results:

- `template` cold total: 93.801 → 93.357 ms median; warm analysis paired change: +0.016 ms / +3.2%.
- `edit` cold total: 96.168 → 99.170 ms median, with +0.694 ms / +0.7% paired change; edit and restore paired changes were +3.5% and +0.5%.
- `large` first analysis paired change: −17.772 ms / −3.4%; warm paired change: +0.007 ms / +1.2%. RPC and transfer counters were unchanged in these scenarios.

Ran all four selected-consumer drivers serially with the same harness and pinned editor:

```text
node tests/performance/batch.mjs cli sequential
node tests/performance/batch.mjs cli batch
node tests/performance/batch.mjs editor sequential
node tests/performance/batch.mjs editor batch
```

| Scenario                         |        Sequential |             Batch | Main evidence                                                  |
| -------------------------------- | ----------------: | ----------------: | -------------------------------------------------------------- |
| CLI, 1 file, cold total          |        525.917 ms |        526.924 ms | Neutral single-file control; 261 initial requests in both arms |
| CLI, 1 file, warm                |          0.537 ms |          0.546 ms | No meaningful regression                                       |
| CLI, 16 files, cold total        |        684.655 ms |        593.773 ms | 13.3% lower median                                             |
| CLI, 16 files, warm              |          6.991 ms |          2.296 ms | 67.2% lower median; 48 → 12 requests                           |
| CLI, 16 files, first             |        591.108 ms |        505.994 ms | 664 → 308 requests; one final generation                       |
| Editor, 1 file, initial / edited | 24.839 / 2.901 ms | 22.917 / 3.024 ms | No threshold crossing; 138 requests in both arms               |
| Editor, 4 files, initial         |         57.492 ms |         35.235 ms | 7 → 4 rule passes; 274 → 148 client requests                   |
| Editor, 4 files, edited          |          8.920 ms |          4.783 ms | One pass per file on the retained final view                   |

For the 16-file CLI case, measured host peak RSS was 306.3 → 282.1 MB and sampled native-child RSS was 268.3 → 256.7 MB. These are process-level observations with the documented sampling limits, not proof of a per-project memory bound. Editor memory covers the shared Extension Host and likewise cannot attribute retention to one project.

Production scheduling and provider-triggered editor adoption remain outside this change under #8. No additional follow-up is required by this review.

## Verdict

**Pass. No open review findings.** The specifications and implementation satisfy the reviewed #49 contracts, legacy-facing behavior is preserved, and the measured batching improvements do not introduce a sustained single-file or core-scenario regression. The reviewer changed only this report.
