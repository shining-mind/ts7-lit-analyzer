# Proposal

## Why

[Issue #39](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/39) separates component collection from the lifetime of semantic references. Today the collector also owns checker state and expression lookup, so changes to collection can affect lazy template queries and reference validity after an edit.

## What Changes

- Construct one private `SnapshotSemantics` for the final discovery snapshot using its existing TS7 program and checker. Move ownership of the handle store and range index out of the collector. Share the service across collection, lazy member resolution, expression queries and assignability.
- Limit the collector to building component records. Keep decisions about record reuse and successor eligibility with discovery. Let the semantic service resolve only explicitly registered successors.
- Keep the collector's member and parameter traversal sequential for this change. Preserve output order, cancellation, snapshot isolation, lazy work and current public entrypoints.
- Keep the internal reference store and range index independent of component records and binding policy. Verify this boundary with internal tests. Preserve the existing binding adapter and discovery API without introducing a general wrapper over TS7.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` — preserve standalone discovery and require lazy expression queries, shared snapshot identity and explicit transfer of eligible member references. Preserve public signatures and all accepted registry and template behavior.

## Impact

The primary work is in `packages/cem-analyzer-ts7/src/semantics`, snapshot construction, discovery orchestration and lazy queries. Internal tests and architecture documentation change with these boundaries. Registry and template tests exercise the same public APIs. No additional runtime, workspace package, native process or TypeScript dependency is required.

This PR ends at the internal split. The next PR will allow `analyzer-core` to depend directly on TS7 and supply a shared context to `cem-analyzer-ts7` while preserving standalone discovery. A third PR will move Lit binding checks to the core using that context. Resume [batching #34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34) only after all three changes are verified.
