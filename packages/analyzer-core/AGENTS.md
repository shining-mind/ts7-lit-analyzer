# Lit analysis

**Lit is the only template framework this package analyzes.** A Lit template can use Web Components built with any framework supported by `cem-analyzer-ts7`. Keep support for HTML, SVG, CSS and SCSS within the scope of Lit templates and related stylesheet features.

## From component declarations to bindings

- **Component discovery (`cem-analyzer-ts7`).** Use the registry to obtain registrations, public members, metadata and distinct read and write types. Fix missing declaration evidence in discovery. Never reconstruct a component's public API from its use in a template.
- **Registry session (`analyzer-core`).** Coordinate embedded discovery, project scope, overlays and snapshot lifetime in one `RegistrySession` per TypeScript project. Use the published `RegistryView` for component lookups and `src/semantics.ts` for operations on opaque references. Keep Lit binding decisions out of the session.
- **Template semantics (`analyzer-core/src/template/semantics/`).** Resolve the receiver, namespace, binding target and expression type. For a property write, request the component member's write type through the registry. Resolve native DOM targets through the project's checker. Never substitute a getter type for a missing write type.
- **Documents and ranges.** Preserve mappings between virtual markup or stylesheet documents and the original UTF-16 source. Keep diagnostics, hover, navigation and edits aligned across expressions and escapes.

## Shared semantics for rules and language features

- Before adding a lookup, check how rules, completion, hover and definition resolve the same target. Put shared decisions about identity, aliases, namespace and available evidence in `src/template/semantics/`. Keep snapshot access and expression lookup in the binding context. See [BD-7](../../docs/known-deviations.md#bd-7-rules-and-language-features-resolve-some-facts-separately) for the remaining overlaps.
- Request only the facts each caller needs. Distinguish a known target, a confirmed absence and unavailable evidence. A known name can still support navigation when its write type is unavailable. Keep feature queries independent of rule enablement, severity and suppression.
- Test the same fixture through the affected rules and features. Check that they resolve the same declaration while respecting different read, write and display requirements. Compare eager and lazy results. Verify that a refresh cannot leak stale facts through a reused document.
- Each [rule](README.md#adding-a-rule) decides applicability, failure, message and original range. Never pass a precomputed verdict to a rule visitor. Keep traversal, configuration, suppression, cancellation and reporting in `src/template/rule-engine/`. Disabling the responsible rule must never relabel its failure under another ID.
- Use the captured TypeScript checker for assignability. Report incomplete coverage separately from rule violations when required evidence is unavailable.
- Return host-neutral data from `complete()`, `hover()` and `definition()`. Core computes candidates, replacement ranges, signatures, documentation and declaration targets. Hosts register providers, translate offsets to editor positions and construct editor-specific objects.

## Snapshot consistency

- Resolve both operands in the same project and snapshot. Reuse checker access and existing traversals. Keep native objects within the lifetime of the captured snapshot.
- Adopt only the current view returned by the operation's own enrichment. Hold reader leases until native work settles. Validate the final generation before returning diagnostics or features, even for empty results. Discard cancelled or superseded batches as a whole.

## Incremental analysis

- **Limit invalidation and recomputation to results that may depend on a change.** Use verified changes to project inputs and discovery records to identify affected consumers. An unchanged template can depend on a changed setter, global registration or `HTMLElementTagNameMap` augmentation. A missing direct import cannot establish independence.
- Reuse unaffected work only while its dependencies are verified. If observation has a gap or module resolution, project membership or configuration may have changed, revalidate the uncertain scope before reuse. Never carry checker objects across snapshots.
- Compare incremental results with a fresh analysis. Pair a change to an unrelated file with a change to a declaration used by an unchanged consumer. Check work counts for both, including resolution checks, indexing and template checks. Reusing the final result can still involve rebuilding the whole index.

## Entry points and limits

- `@ts7-lit-analyzer/analyzer-core` exposes shared sessions, registry views, diagnostics and features. Use discovery only through its root and `./embedded` exports. Use one TypeScript client per spawned registry session or shared server connection.
- `@ts7-lit-analyzer/analyzer-core/server` connects to an existing API pipe. Keep it usable from Node.js and isolate project leases on the shared connection.
- `@ts7-lit-analyzer/analyzer-core/project-settings` supplies shared project configuration and rule profiles. Keep [CLI-specific parsing](../../docs/known-deviations.md#bd-8-core-interprets-command-line-spellings-of-rule-levels), report formatting, open-document tracking and multi-project scheduling in their hosts. Do not import the CLI, the extension or VS Code.

## Current exceptions

Discovery still provides template extraction and general-purpose type queries. Preserve its [standalone contract](../../openspec/specs/ts7-component-discovery/spec.md#requirement-generic-discovery-operations-after-binding-migration) during the [planned migration](../../docs/known-deviations.md). Keep new consumer expression analysis in core.

[BD-6](../../docs/known-deviations.md#bd-6-framework-neutral-registry-queries-live-in-core) proposes moving `RegistryView` and framework-neutral lookups to `cem-analyzer-ts7`. Keep the existing core exports compatible. Retain session coordination and the combination of verified records with provisional documentation for language features in core. Never let presentation data become typing evidence.

## Required checks

From the workspace root, follow the [tooling guide](../../.agents/docs/tooling.md). Run `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke` for core changes. After `pnpm build`, use `pnpm test:registry` for registry changes and `pnpm test:baseline` for bindings and rules. Test precedence with the responsible rule disabled. Check editor features with `pnpm test:e2e`. Use [paired measurements](../../.agents/docs/performance.md#compare-two-revisions) for runtime changes.
