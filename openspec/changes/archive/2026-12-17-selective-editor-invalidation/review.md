# Review: selective-editor-invalidation

- Date: 2026-12-16
- Base: `9d1d86a`
- Issue: [#71](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/71)
- Specification review: **Pass — no open findings**
- Implementation review: **Pass — previous merge blocker resolved**

## Specification review

Reviewed the proposal, design, tasks and all three deltas against issue #71, the accepted `vscode-lit-analysis`, `component-registry` and `editor-host-orchestration` requirements, the active #70 synchronization contracts, and the legacy parity baseline.

The requirements cover both reported failures without weakening existing trigger, publication or residency guarantees:

- Independent projects retain accepted Problems and property features, including pending and in-flight work. Exclusion requires committed-program evidence, with conservative invalidation for uncertain membership, references, registrations, ambient declarations, configuration and routing.
- Dependent consumers reconcile all tracked and external contributors at the eligible trigger. Deferred `onSave` edits cannot be released by providers or disk events, dirty buffers remain authoritative, and external changes require a synchronized canonical candidate before publication.
- Owner, revision, generation and input-lifetime guards extend through final provider return. Late success, failure, cancellation, cleanup, eviction and reconnect cannot overwrite a newer publication or resurrect a runtime.
- Watcher replacement, deletion, recreation, atomic replacement and reactivation are covered. Background models neither initiate work nor become analysis roots.

The performance criteria distinguish analysis starts, actual template checks, synchronization attempts and accepted publications. Independent fixtures require zero additional checks, while tasks require paired before/after measurements and investigation of threshold crossings. Watcher and evidence state is bounded by resident ownership and active changes.

No new legacy behavior deviation is proposed. The change preserves the existing `onType`/`onSave` policy and current diagnostic/property semantics while fixing freshness and independence. The design also retains package boundaries and prohibits server-buffer writes, native-handle exposure, source-body logging and undocumented server notifications.

Validation passed:

```text
pnpm exec openspec validate selective-editor-invalidation --strict
Change 'selective-editor-invalidation' is valid
```

No specification findings are open. This verdict reviews the planned contracts only; implementation claims and checked tasks require separate verification.

## Implementation review — 2026-12-17

### Merge blocker — resolved

#### 1. A creation known to another resident suppresses membership revalidation

`packages/vscode-extension/src/host/coordinator.ts:721` computes `existing` across all residents and uses it at `coordinator.ts:738-745` to skip an unknown path for a structural event. Consider a newly created file that is absent from resident A's committed evidence but already present in resident B's evidence. For A, `known` is false and its old membership evidence can make `affected` false; the global `existing` is true, so A is skipped even though the creation can admit the file through A's configured include set or change its registrations and ambient inputs.

This violates the external-change and selective-reconciliation requirements: creation must revalidate prior exclusion against each resident's own prior and candidate evidence. Another resident's membership does not prove that A is unaffected. The result can leave stale Problems and property features in A.

A controlled Extension Host probe reproduced the condition: 88 existing tests passed and the added case failed because A remained `stale === false` after `external(file, true)` while B already listed the file.

**Fix:** remove the cross-resident `existing` shortcut for create/delete events. Classify structural events per runtime against that runtime's prior and candidate evidence; conservatively invalidate when new membership cannot be excluded.

**Regression case:** keep the two-resident controlled test where A previously excludes a file inside its potential configured membership and B already includes it. A creation event must invalidate and schedule A. Also cover the real-host creation of a registration or global declaration in this configuration and verify the unchanged consumer refreshes without an edit.

**Resolution — verified 2026-12-17:** the cross-resident `existing` shortcut is removed. `coordinator.ts:732-742` now applies the unknown-path exclusion only to non-structural events, so creation and deletion are revalidated independently for every resident. This is conservative for uncertain membership and does not use another project's evidence to suppress invalidation.

Both requested regressions are present and pass. The controlled case at `packages/vscode-extension/src/test/scheduling.test.ts:795` verifies that A becomes stale and pending while an ordinary change remains excluded. The real-host case at `packages/vscode-extension/fixtures/native-preview/selective.mjs:377-426` holds the creation notification until the observer project commits the file, then replays it and verifies registration diagnostics and hover in the unchanged consumer, source membership, and subsequent deletion. The consumer document version remains unchanged.

### Memory investigation — no retained-memory regression confirmed

The reported +90% and +62% figures are `heapUsed` observations without forced garbage collection, not retained-size measurements. I repeated the pinned Native Preview scenarios on the same machine with Node 26.12.1, TypeScript 7.1.0-beta and VS Code 1.140.0:

- Standard `pnpm perf editor editor-discovery`: Editor `afterClose` heap was 43.31 MB on base and 80.95 MB on the candidate, but Editor discovery was 100.39 MB on base and 100.17 MB on the candidate. The reported discovery increase therefore did not reproduce. Editor RSS changed from 299.79 MB to 311.39 MB (+3.9%); discovery RSS changed from 300.32 MB to 299.88 MB.
- Three additional direct Editor trials gave candidate `afterClose` heap values of 84.69, 81.18 and 84.56 MB. A probe with only directory-watch creation disabled gave 85.38, 65.16 and 45.69 MB. This large overlap shows that the single heap observations cannot attribute the increase to watchers.
- Post-GC V8 heap snapshots after close contained 46.295 MiB on base, 46.043 MiB on the candidate and 46.353 MiB in the no-directory-watch probe. The candidate therefore retained 0.251 MiB less than base in the direct comparison, not approximately 38 MiB more. Strings, code, arrays and object totals showed no corresponding retained growth.

The evidence does not support a memory leak or a persistent +90%/+62% memory regression in this implementation. The table reflects different garbage-collection phases and allocation timing. No production memory finding is open. Future memory comparisons should report repeated post-GC retained sizes or heap snapshots separately from `heapUsed` and RSS; the current guide already notes that unforced-GC checkpoints cannot establish retention.

### Validation

Passed on the candidate:

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
```

The following also passed: `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke`, `pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test`, and `pnpm test:e2e` with the pinned Native Preview archive. The latter included the real Extension Development Host, provider, CLI parity and selective independent/referenced/disk-edit scenarios.

After the resolution, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and the complete `pnpm test:e2e` passed again on 2026-12-17. The Extension Host suite reported 89 passing tests, including the new controlled regression. The real-host selective run passed `registration already listed by another project`, its deletion, and all pre-existing selective scenarios. The first E2E attempt stopped before running tests because `NATIVE_PREVIEW_VSIX` was unset; rerunning with the digest-verified pinned archive from the local VS Code cache passed.

`pnpm perf:compare --base 9d1d86a1be12794d532f778fe04917b216ca8140 template edit large` completed six alternating pairs without correctness failures or threshold crossings. Request and transfer counters were stable. The largest ordinary operation change was `editAndAnalyze`: +0.561 ms (+4.23%). `large.firstAnalysis` had +8.390 ms paired median but only +1.43%, below the investigation threshold; its head MAD was 30.621 ms.

`pnpm exec openspec validate --all --strict` passed all 11 items. The intentional failing probe above is not a pre-existing test failure and is confined to the isolated review worktree.
