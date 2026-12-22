# Proposal

Tracking issue [#44](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/44) depends on the completed [#39](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/39) and blocks [#34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34).

## Why

[Template analysis #37](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/37) left Lit usage rules in the component discovery engine. This change gives the core ownership of the TS7 context used by embedded discovery and moves consumer checks onto that same context in one PR.

## What Changes

- Add a direct, version-aligned TypeScript dependency to `analyzer-core`. Let the core own one TS7 client per registry session and the lifetime of its snapshots. Support embedded discovery alongside the existing self-managed entry point.
- Publish a consistent final program, discovery result and registry view after graph expansion. Allow lazy enrichment to advance the view generation within that context. Resolve opaque member references while preserving reuse, cancellation, bounded retention and disposal.
- Move expression lookup, Lit value classification, static-value detection, property assignment, boolean checks and listener checks into `analyzer-core`. Use the same final program, snapshot and checker as embedded discovery.
- Keep framework recognition, public API evidence, member lookup and reference reuse in `cem-analyzer-ts7`. Preserve standalone collection, generic semantic operations and neutral tagged-template records. Do not inspect component templates to infer public API metadata.
- **BREAKING** Remove `getTemplateBindingSemantics` from discovery and registry sessions, the framework strategy hook and the engine's binding-specific type exports. Preserve the core's two compatibility aliases. Do not introduce a public type inspection API.
- Preserve the public template analysis entry point, diagnostics, issues, property features, source ranges and project-source restrictions. Hosts continue to consume serializable results.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [ts7-component-discovery](./specs/ts7-component-discovery/spec.md) — support self-managed and borrowed contexts, checked access to members and independent public API collection.
- [component-registry](./specs/component-registry/spec.md) — own the shared context, coordinate publication, cancellation, timing and shutdown, and expose framework-neutral member information.
- [lit-template-analysis](./specs/lit-template-analysis/spec.md) — check usage in the core against the captured TS7 context, preserving observable behavior across updates, cancellation and disposal.

## Impact

This PR combines steps 2 and 3 of the [architecture migration](../archive/2026-12-13-separate-snapshot-semantics/design.md#migration-plan). First verify shared context ownership with the existing adapter. Then switch the core to direct binding checks and remove that adapter before merge. The intermediate state is a test checkpoint within this change.

Update both packages, dependency metadata, callers, tests and architecture guidance together. No new workspace package, additional TS7 process, host feature or framework plugin API is required. [Batching #34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34) follows independent verification of the sequential implementation.
