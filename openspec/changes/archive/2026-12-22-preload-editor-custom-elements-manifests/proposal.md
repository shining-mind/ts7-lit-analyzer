# Proposal

## Why

The [#83 study](../../../../docs/research/2026-12-22-cem-startup.md) found useful names in local Custom Elements Manifests (CEMs) before TypeScript was ready. The production design takes its first chance to use those names from the current TypeScript program, before discovery finishes. This reuses the ordinary template extraction path and avoids a separate source scanner.

## What Changes

- After validating the first TypeScript program, load local manifests connected to the open document's package and its direct static runtime imports as resolved by that program. Keep the existing lazy scope, registration index and dependency verification.
- Feed CEM and discovery evidence into **one component registry**. Publish each successor component atomically. Discovery replaces only decisions completed for the same component class, declaration and analyzed scope. Preserve independent documentation and distinguish a verified negative from missing evidence.
- Allow a narrow exception to the confirmed-binding policy between program admission and the first committed discovery view. An ordinary completion or hover can present an unambiguous documented name and prose without a badge. A stale manifest can briefly suggest a name that discovery later rejects. No preliminary answer authorizes checks, navigation, types or conversions.
- Match manifest class references against the declarations resolved in the current TypeScript project. Keep independently validated descriptions and documented events visible alongside verified details. Preserve binding and CLI semantics. Measure actual package selection, early responses, verified feedback and retention separately in the production host.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` supplies local manifest evidence and reports which scoped discovery decisions are final.
- `component-registry` owns the shared entries, identity transition, provenance and atomic reconciliation.
- `lit-template-analysis` provides a limited source-mapped name query independent of semantic template analysis.
- `editor-host-orchestration` scopes preload, startup admission, freshness and cleanup to live inputs.
- `vscode-lit-analysis` defines early presentation and the transition to confirmed features.

## Impact

This production follow-up to [#83](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/83) depends on [independent CEM byte accounting](../2026-12-22-allow-large-custom-elements-manifests/proposal.md). Track implementation separately from the experiment. It reuses the existing native TypeScript session and template extractor. Standalone CSS and SCSS support remains in [#9](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/9).
