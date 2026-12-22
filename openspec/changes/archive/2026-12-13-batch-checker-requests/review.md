# Review: batch-checker-requests

- Date: 2026-12-13
- Base: `c41af56a` (merge of the previous OpenSpec archive)
- Issue: [#34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34)
- Original review result: **Changes requested — one medium-severity scheduling gap and one low-severity redundant-work finding**
- Re-review result: **Pass — no open findings remain**

## Original findings — resolved

### Medium: Source-membership metadata bypasses bounded scheduling and failure draining

References:

- `packages/cem-analyzer-ts7/src/session/snapshot-factory.ts:227-247`
- `openspec/changes/batch-checker-requests/design.md:13-15`
- `openspec/changes/batch-checker-requests/specs/ts7-component-discovery/spec.md:3-17`

`SnapshotFactory.sourceFiles` still starts every `getSourceFileMetadata` operation through one unbounded `Promise.all`. This is an independent discovery-input phase over the complete program file set, but it does not use the new bounded scheduler. On a large project all metadata operations are queued together. If several operations fail, `Promise.all` can surface an earlier temporal rejection before the other started operations settle, rather than draining the group and selecting the first failure in input order.

This leaves part of the discovery pipeline outside both the bounded-group and failure-draining contracts. The green `mapInBatches` unit tests do not exercise this path.

**Recommended resolution:** collect source metadata through `mapInBatches`, assembling the `sourceFiles` set only after ordered results arrive. Add a fault-injection test with multiple differently delayed failures that proves the whole bounded group drains, the first input failure wins, and no later group starts.

### Low: The default-library prefilter repeats identical metadata queries within one snapshot

References:

- `packages/cem-analyzer-ts7/src/semantics/collector.ts:211-225`
- `packages/cem-analyzer-ts7/src/semantics/collector.ts:228-238`
- `openspec/changes/batch-checker-requests/proposal.md:9-11`

`onlyDefaultLibrary` calls `getSourceFileMetadataByPath(path)` for every eligible symbol without caching by path. The path normally identifies the same source file for many members, so this adds redundant checker subrequests inside the larger transport batches.

I instrumented the built implementation while collecting a class with 70 numeric fields. The probe observed 468 calls over only two unique paths: 328 for `lib.dom.d.ts` and 140 for the component source. The repeated calls are therefore deterministic and not a timing artifact.

The checker benchmark also shows a small, reproducible transport-payload increase despite the large latency and RPC improvements:

| Metric                                  |       Base |  Implementation |
| --------------------------------------- | ---------: | --------------: |
| `checker` first-collect request batches |      4,048 |              93 |
| `checker` bytes sent                    |    548,226 | 587,287 (+7.1%) |
| `checker` bytes received                | 12,110,841 |         904,952 |

**Recommended resolution:** memoize the default-library verdict or metadata lookup by path within the snapshot-scoped collector, evicting failed promises so a later operation can retry. Add a regression test with several members from one source that asserts one metadata lookup per path and preserves mixed-declaration behavior.

## Requirement review

| Area                                    | Result                                  | Evidence                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bounded member and parameter collection | Pass                                    | `mapInBatches` bounds groups, preserves input indices and assembles results in order. Tests cover 70 fields, nine parameters, hidden members, inherited members, deferred types, flags and issue order.                                                                                                |
| Failure ordering and draining           | **Fail for source-membership metadata** | The shared helper drains each group and reports the first input rejection without advancing. `SnapshotFactory.sourceFiles` bypasses it as described above.                                                                                                                                             |
| Ordered discovery output                | Pass                                    | The recorded eager fixture contract passes with order-independent symbol-ID normalization. Registration, class and member results retain ordered assembly after concurrent reads.                                                                                                                      |
| Lazy registration-only refresh          | Pass                                    | The new tests compare renamed tags, shifted ranges, changed targets and documented-name precedence with a fresh scan. My additional probe confirmed an unchanged previous view, rejection of an affected old reference, successor resolution for an unaffected component, and fresh-index equivalence. |
| Semantic reference identity             | Pass                                    | Read, write and signature origins remain separate. Shared primitive types do not merge member references, and eager/lazy successor tests pass.                                                                                                                                                         |
| Retry and cache isolation               | Pass for the reviewed paths             | Failed class, member and primitive-display lookups are evicted. Successful member queries are copied before returning. Template extraction caches private snapshot-local records and returns clones.                                                                                                   |
| Cancellation and stale publication      | Pass                                    | Existing cancellation, cold-concurrency, snapshot-reference and retention suites pass. Enrichment and member queries retain their captured snapshot and check currency before publication.                                                                                                             |
| Public API and package boundaries       | Pass                                    | Packaging, shared discovery integration, registry integration and real VS Code Extension Development Host tests pass without adding a host or native-runtime dependency.                                                                                                                               |
| Performance target                      | Large improvement; not uniformly 10×    | Cold-operation speedups range from 2.23× to 5.82× in the standard discovery scenarios. Large edit/update scenarios exceed 10×. See the measurements below.                                                                                                                                             |

The ordered scheduling, semantic-origin and publication requirements are otherwise implemented consistently with the proposal. The two findings above remain open.

## Validation

The following checks passed on the reviewed implementation:

- `git diff --check`
- `pnpm build`
- `pnpm typecheck`
- `pnpm lint` — 0 warnings and 0 errors
- `pnpm format:check`
- `pnpm exec openspec validate --all --strict` — 7 passed, 0 failed
- `pnpm test` — 66 core smoke tests, 2 CLI smoke tests, 4 workspace tests, 183 engine tests, 7 shared discovery integration tests, 8 registry integration tests, packaging, 48 template/legacy integration tests, 162 legacy baseline tests with 3 intentional skips, and 23 real Extension Development Host tests

Additional read-only probes passed:

- Two concurrent eager `collect()` calls both fulfilled on the base and implementation.
- A lazy multi-file tag-rename probe matched a fresh scan, preserved the old view, rejected the affected reference and resolved an unaffected component's successor reference.
- The default-library metadata probe supplied the redundant-query evidence for the second finding.

## Performance

Environment: Node `v26.12.1`, macOS arm64, Apple M4 Pro. I ran all nine `pnpm perf` scenarios serially on the implementation and on a clean detached worktree at `c41af56`. The current `run.mjs` and `trial.mjs` were copied unchanged into the base worktree so both revisions exercised identical benchmark code. The temporary worktree was removed after comparison.

| Scenario / primary metric          |        Base | Implementation | Speedup | Request batches: base → implementation |
| ---------------------------------- | ----------: | -------------: | ------: | -------------------------------------: |
| `template` cold total              |   269.27 ms |       92.47 ms |   2.91× |            1,532 → 60 (first analysis) |
| `edit` cold total                  |   273.34 ms |       88.28 ms |   3.10× |    286 → 48 (edit), 326 → 61 (restore) |
| `eager` cold total                 |   895.20 ms |      212.56 ms |   4.21× |                            6,614 → 123 |
| `checker` cold total               |   454.47 ms |       83.48 ms |   5.44× |                             4,048 → 93 |
| `lazy` cold total                  |   342.48 ms |      153.45 ms |   2.23× |                             1,356 → 94 |
| `large` cold total                 | 2,835.74 ms |      487.20 ms |   5.82× |                           23,755 → 269 |
| `large-edit` root-only median      | 1,118.75 ms |       23.90 ms |  46.81× |                              9,490 → 7 |
| `large-edit` with-imports median   | 1,116.21 ms |       42.23 ms |  26.43× |                             9,491 → 14 |
| `large-member` update/query median | 2,189.30 ms |      188.88 ms |  11.59× |                           20,397 → 181 |
| `parser` raw-32k median            |   0.8962 ms |      0.8939 ms |   1.00× |                   Unmeasured by design |

All benchmark correctness assertions passed. Cached collection retained its zero-RPC guarantee. Warm template analysis improved from 0.6790 to 0.4991 ms, large warm analysis from 1.9452 to 0.5295 ms, and lazy repeated member queries from 0.2384 ms with 3 requests to 0.0024 ms with no requests. No median or p95 crossed the documented regression-investigation thresholds; parser scaling remained consistent with the base.

The proposal's tenfold aim is achieved for the large edit/member scenarios, but not for every complete cold discovery operation. Transport reduction is substantial throughout; it should not be reported as a universal tenfold latency improvement. The `checker` byte-sent increase is covered by the second finding rather than omitted behind the improved request count.

## Process notes

- The unrelated untracked `.vscode/` content was excluded from the review and left untouched.
- No implementation or specification files were changed during review; this report is the only review artifact written.
- Acceptance and archiving should wait until the two findings are resolved or explicitly accepted with a documented rationale.

## Implementation follow-up (2026-12-13)

Both findings have fixes and regression tests in the working tree. Independent re-review is pending. The findings and measurements above describe the original review.

- **Source membership.** `SnapshotFactory.sourceFiles` filters dependency paths before scheduling metadata reads in groups of 256. It assembles the set in program order. A test with 600 inputs makes the second lookup reject first and a third finish after the first rejection. It verifies the first input error, complete drain, no second group and ordered results on retry.
- **Library checks.** `ComponentCollector` shares one pending verdict per TS7 path between prefiltering and the selected declaration. The cache belongs to one collector and evicts rejections. The test injects a failure at the program API boundary and verifies retry, one successful lookup per path and selection of the authoritative declaration in a merged symbol.
- **Transport clarification.** The 70-field probe now calls `getSourceFileMetadataByPath` twice. TS7 already caches the underlying request on the program, so the original method-call count overstated the number of native requests. The collector fix eliminates local repetition. The checker payload remains unchanged. TS7 timing counts method names and request wrappers inside `batchRequests`, while individual calls count only their parameters. Bounded source scheduling adds one request batch on the 500-card fixture.
- **Verification.** Both new tests failed on the reviewed code and passed after the fixes. Run `node --test packages/cem-analyzer-ts7/test/collection-batching.test.ts` after building. The full workspace suite passed with 506 tests including 23 Extension Host tests and three additional legacy skips. Build, typecheck, lint, formatting, strict OpenSpec validation and all nine performance scenarios passed their correctness checks. A repeated eager member lookup showed a higher microsecond-scale p95 on rerun with zero RPC and a lower median.

## Re-review after the fixes

### Source-membership scheduling — resolved

`SnapshotFactory.sourceFiles` now filters dependency paths and passes the remaining names through `mapInBatches` with a bound of 256 (`snapshot-factory.ts:228-245`). It constructs the result set from ordered outputs rather than mutating shared state as operations finish.

The regression test supplies 600 inputs and injects two failures with different completion timing. It proves that only the first 256 inputs start, every started operation finishes before rejection, the first input error wins, and the next group is not dispatched. A successful retry also verifies source order and exclusion of default/external libraries. This resolves the medium-severity finding.

### Default-library lookup repetition — resolved

`ComponentCollector` now owns a snapshot-local `Map<PathKey, Promise<boolean>>`. Both the prefilter and the authoritative declaration check share the same pending verdict, and rejection evicts the entry (`collector.ts:56-57`, `collector.ts:213-243`, `collector.ts:254-262`). Mixed declarations still bypass the prefilter and follow normal declaration selection.

The regression test covers transient failure and retry, one successful lookup per path, 70 repeated fields and a merged declaration. I also repeated the original 70-field probe against the corrected build:

```json
{"calls": 2, "uniquePaths": 2}
```

Thus each unique path is now queried once at the program API boundary. The `checker` payload remains 587,287 bytes sent, so the removed JavaScript-level repetition was not the cause of the previously observed 7.1% byte-sent difference. That difference is not accompanied by increased RPC or a sustained latency regression. The low-severity redundant-work finding is resolved; the original report's method-call evidence should not be interpreted as a count of distinct native requests.

### Reviewer validation

The following checks passed on the corrected implementation:

- `git diff --check`
- `pnpm build`
- `node --test packages/cem-analyzer-ts7/test/collection-batching.test.ts` — 9 passed, 0 failed
- `pnpm typecheck`
- `pnpm lint` — 0 warnings and 0 errors
- `pnpm format:check`
- `pnpm exec openspec validate --all --strict` — 7 passed, 0 failed
- `pnpm test` — 506 passing tests, including 185 engine tests, shared discovery and registry integration, packaging, 162 legacy baseline tests with 3 intentional skips, and 23 real Extension Development Host tests

### Performance after the fixes

I repeated all nine scenarios on the corrected implementation and compared them with the original clean-base measurements. All correctness checks and zero-RPC cached-collection guarantees passed.

| Scenario / primary metric          |        Base | Fixed implementation | Speedup |
| ---------------------------------- | ----------: | -------------------: | ------: |
| `template` cold total              |   269.27 ms |             91.77 ms |   2.93× |
| `edit` cold total                  |   273.34 ms |             90.30 ms |   3.03× |
| `eager` cold total                 |   895.20 ms |            217.88 ms |   4.11× |
| `checker` cold total               |   454.47 ms |             85.10 ms |   5.34× |
| `lazy` cold total                  |   342.48 ms |            155.93 ms |   2.20× |
| `large` cold total                 | 2,835.74 ms |            501.58 ms |   5.65× |
| `large-edit` root-only median      | 1,118.75 ms |             25.45 ms |  43.96× |
| `large-edit` with-imports median   | 1,116.21 ms |             44.20 ms |  25.25× |
| `large-member` update/query median | 2,189.30 ms |            195.34 ms |  11.21× |
| `parser` raw-32k median            |   0.8962 ms |            0.9268 ms |   0.97× |

Bounded source scheduling adds one transport batch to the large and edit scenarios; the strong latency improvements remain. No median crossed the documented regression threshold, including the 3.4% parser variation.

The first fixed run raised eager cached-collection p95 from 0.0024 to 0.0038 ms. Following the performance guide, I repeated `pnpm perf eager` on the clean base and fixed implementation with identical harness code. The repeat produced 0.0025 ms on base and 0.0027 ms on the fix, so that signal was not sustained. Repeated-member p95 varied in the opposite direction between the two series (base 0.0042 → 0.0037 ms; fix 0.0029 → 0.0051 ms), with a 0.0007 ms median and zero RPC on both revisions. There is no sustained performance regression.

### Final assessment

**Pass. No open review findings remain.** Both original findings have implementation fixes, focused regression coverage and independent verification. The change preserves the accepted discovery, semantic-reference, cancellation, publication, packaging and editor behavior. Its performance claims remain qualified as measured above rather than a universal tenfold cold-discovery speedup.
