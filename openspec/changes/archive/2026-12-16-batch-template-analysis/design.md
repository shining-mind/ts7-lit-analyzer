# Design

## Context

[Issue #49](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/49) covers one project at a time. The CLI already calls `collectScope` for the selection. Each subsequent `analyzeFile` can enrich a different component and publish its own generation. In VS Code, `analyzeScope` rechecks earlier files whose generation no longer matches. Concurrent single-file calls would still compete for publication.

## Goals / Non-Goals

Share component preparation across all inputs while preserving file-local rule decisions, source ranges, cancellation and ownership. Limit active work independently of selection size. Keep scheduling, project selection, discovery across snapshots, rule precedence and production editor adoption outside this change.

## Decisions

### 1. One session call, ordered results

Add `analyzeFiles(fileNames: readonly string[], options?: DiscoveryOperationOptions): Promise<readonly TemplateAnalysisResult[]>` to `TemplateAnalysisSession`. The same session is exposed by `ServerProject.templates`. Capture the input sequence before awaiting. Return one immutable result per input position, sharing a result for repeated identical strings. Preserve caller spelling as in `analyzeFile`. Hosts retain their own selection and path deduplication policies. After a cancellation check, an empty list returns an empty list without creating a scope or changing `current()`.

Keep `analyzeFile` as a single-result entry point over the same analysis stages. Update typed substitutes and CLI observation hooks together. Adding a required method affects structural implementations of the interface. A separate public session type would make the two hosts maintain different entry points.

### 2. Establish the whole scope before preparing documents

Use one lazy `collectScope` with `projectSourcesOnly: true` over the distinct inputs, including cold admission. Validate all eager inputs before collection. A server-backed session must already admit the requested consumers on its supplied program. The caller owns opening or refreshing that program. Never expand a supplied scope by starting a second program. A rejected selection cannot publish a valid prefix.

Capture the resulting view and read lease. Use a separate `BindingContext` per file so equal offsets cannot share expressions. Extract and prepare documents in bounded groups. Reuse `requiredComponentIds` with the active rule policy, including configuration evidence in sources without templates. Combine IDs across **all** groups. Enrich the union once when necessary and adopt only the current view returned by this operation on the captured context and snapshot. Eager analysis and a fully enriched scope need no enrichment.

### 3. Check against the final generation and publish together

Finish preparation before the first rule traversal. Running rules after each group would reintroduce the earlier-file retry across group boundaries. Use a small internal concurrency limit for independent files in both phases. Keep ordering and precedence within each file. Store outputs by input index. Reuse the existing issue sort, suppression, document mapping and checker path.

Limit in-flight reads and checker contexts. Retain the immutable documents, pending cache entries and result slots needed for final publication. Release temporary source and expression state as each group finishes. Measure retained memory as well as concurrency. A bound on active files does not bound total output size.

Recheck cancellation and view identity at asynchronous boundaries. Stop dispatching new work on failure and drain started siblings under the read lease using the existing settlement pattern. Only after a final synchronous freshness check, publish pending documents, register every result for `projectEdits` and set `current()` to the last input's result. A failed operation leaves previous template publication untouched. A committed registry mutation may already have advanced the view, so the existing freshness checks still apply to prior results. Rolling back a shared registry could invalidate unrelated readers.

### 4. Keep host policy at the boundary

The CLI passes its ordered selection once and flattens results in that order. Preserve the existing issue filename fallback, reporting and disposal in `finally`. Let the core own scope admission. Adapt `test/observe-session.ts` to observe a real batch and inject a late failure without running a substitute single-file loop.

For the editor use an isolated Extension Development Host driver with Native Preview and the public server session. Compare the existing sequential check plus final-view retries with one batch on equivalent independent projects. Record actual rule invocations and the generation seen by each one, separately from client RPC. Hold the input set fixed per snapshot. Coordinate with #70 before final integration, using the same acquisition or refresh path for both comparison arms. Leave the production `analyzeScope` switch and its provider-triggered rechecks to #8.

## Risks / Trade-offs

- Later enrichment changes evidence available to earlier files → compare against independent sequential runs on the same scope, rechecking stale results on the final view. Require unchanged CLI output as a separate oracle.
- Stale content can leak through caches or projected edits → pause one file after another finishes, cancel or replace the view, and test the next live call and retained reader cleanup.
- A large selection can increase memory or flood TS7 → stress more files than the internal limit, count peak active work and compare cold, warm and single-file controls.
- #70 changes server ownership and benchmark fixtures → isolate the driver, recheck integration after rebase and repeat the baseline if the measurement conditions change.

## Migration Plan

Land the core operation and CLI adapter together with the fixture updates. Keep the existing single-file caller contract and sequential test controls. A rollback restores the CLI loop before removing the new method. No persisted state changes.
