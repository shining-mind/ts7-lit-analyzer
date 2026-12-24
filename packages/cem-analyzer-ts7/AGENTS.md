# Web Component discovery and registry

`cem-analyzer-ts7` is a standalone, framework-extensible Web Component discovery and registry engine powered by TypeScript 7.

**What does the component expose, and what evidence supports it?** A tool such as a documentation generator must be able to answer this without loading the analyzer core, CLI or editor.

## Scope

- Discover registrations, inheritance, public members, reactive configuration, events, slots, CSS APIs and documentation. Never execute project code or infer public API from rendered markup or consumer usage.
- Keep registration indexing, lazy enrichment, invalidation and record reuse in `src/registry/`. A framework-neutral lookup should work from discovery records alone. For example, resolving an attribute alias identifies a property without deciding whether a Lit binding is valid.
- Isolate framework recognition and framework-specific metadata in `src/strategies/`. Keep discovery independent of missing-import rules and optional manifests.
- Use the checker to establish component facts, including inheritance and member types. For example, `src/recovery/` can use assignability to verify that an installed mixin preserves its declared base.
- Put new consumer expression analysis, binding rules and diagnostics in core. Discovery supplies the setter parameter type. Core decides whether a template expression can be assigned to it. Do not introduce workspace dependencies or host policy here.

## Evidence and completeness

- Use the Custom Elements Manifest (CEM) schema for public records. Keep provenance, semantic references and completeness separate from CEM fields. Never use display text as a checker type.
- When `.d.ts` files are available, they determine the public shape, inheritance and types. Use verified installed JavaScript to supplement registration and framework facts. Without declarations, use checker inference for JavaScript and JSDoc.
- Accept manifest evidence per fact after verifying package and owner identity. A missing entry cannot disprove other evidence. Preserve JSDoc for documented events, slots and CSS APIs.
- Report incomplete coverage when required evidence is unresolved or ambiguous. Preserve independently verified facts and distinguish explicit `any` from missing type information.

## Entry points and snapshot ownership

- `@ts7-lit-analyzer/cem-analyzer-ts7` exposes `createDiscoverySession`, records and opaque references. Standalone sessions own their TypeScript client and snapshots. Keep native objects out of the root API.
- `@ts7-lit-analyzer/cem-analyzer-ts7/embedded` borrows the caller's project context. Detach on disposal and leave the caller's client open.
- Share one final program and checker per snapshot. Keep expression references snapshot-local. Identify member references by owner, member and access role, even for identical native types.
- Track dependencies, invalidate affected facts and reuse records only when their evidence remains valid. Discovery determines which member references and source ranges can carry forward.
- Keep snapshot services, handle storage and neutral contracts independent of CEM, framework strategies and discovery logic, including type-only imports.

## Existing contracts

Preserve [standalone extraction, expression queries and assignability](../../openspec/specs/ts7-component-discovery/spec.md#requirement-generic-discovery-operations-after-binding-migration) until the contract changes. Do not extend [BD-1 through BD-4](../../docs/known-deviations.md) with new template processing, general-purpose type queries or analyzer-wide tracing.

[BD-6](../../docs/known-deviations.md#bd-6-framework-neutral-registry-queries-live-in-core) proposes exposing `RegistryView` and framework-neutral lookups through this package. They are currently exported by `analyzer-core`. Preserve existing imports until migration and keep the mutable discovery indexes private.

## Required checks

From the workspace root, follow the [tooling guide](../../.agents/docs/tooling.md). For discovery changes run `pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test`. Compare eager and lazy results, then compare incremental updates with fresh discovery. For snapshot changes run `pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test:integration snapshot-semantics.test.ts`. Check shared contracts with `pnpm test:integration`. Use [paired measurements](../../.agents/docs/performance.md#compare-two-revisions) for runtime changes.
