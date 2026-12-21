# Known boundary deviations

This is a temporary record of known package-boundary deviations that should be corrected together in one coordinated refactor. The current implementations are intentional performance optimizations. Do not remove them or replace them with full recomputation in order to make the package layout cleaner.

The entries describe the required boundary, not the currently accepted OpenSpec contract. A remediation change must update the affected specifications and architecture documents explicitly.

The [editor invalidation decisions](research/2026-12-21-editor-invalidation-decisions.md) explain the trade-offs behind these implementations. Preserve their checks, work counters and measured behavior when moving them. In the [template edit controls](research/2026-12-21-performance-report.md#work-per-edit), the analyzer makes two metadata queries, skips unchanged imports and parses no dependency JavaScript.

## Target boundary

`cem-analyzer-ts7` answers the question: **what public API does a component expose?**

Its scope includes:

- declarations, inheritance, members, signatures and member types;
- registrations, framework metadata, conversion evidence and documentation;
- CEM-compatible records, provenance, source ranges and completeness;
- snapshots, overlays, generations, caches and selective invalidation needed to collect those facts;
- retrieving types and resolving their snapshot-scoped references.

Its scope excludes:

- extracting or analyzing consumer templates;
- deciding whether a consumer may use a component or binding;
- assignability and other type-compatibility verdicts;
- owning analyzer-wide or editor-wide tracing policy.

Retrieving a type is collection of a fact. Calling `isTypeAssignableTo` is a type check and is outside this boundary, including when its result supports framework recovery.

State and checker access are not deviations by themselves. Inferring `part`, `slot` or other public metadata from render templates remains out of scope; documented JSDoc facts are authoritative for these APIs.

## Performance invariants for every remediation

- Keep one final TS7 program and checker per published snapshot. Do not create another client or compiler program for template analysis.
- Preserve the existing snapshot leases, cancellation, ordered publication, retention and stale-reference rejection.
- Preserve verified reuse of resolution edges, registrations, dependency metadata, enriched records and member origins.
- A proven template-only edit must not cause a full project index, unchanged-import resolution or unrelated class recollection.
- Keep extraction and edit classification incremental. Avoid a second full AST traversal when the existing implementation avoids one.
- Never approximate assignability with syntax, display text or a parallel type checker.
- Preserve operation-local counters, nested async attribution and the absence of unbounded trace retention.
- Measure the same scenarios before and after the refactor. Correct results without matching reuse counters are insufficient.

## BD-1: Consumer template extraction lives in discovery

**Current code**

- `packages/cem-analyzer-ts7/src/templates/tagged-templates.ts`
- `TaggedTemplateRecord` and related DTOs in `packages/cem-analyzer-ts7/src/contracts.ts`
- `DiscoverySession.extractTaggedTemplates` and its per-snapshot cache in `packages/cem-analyzer-ts7/src/session/session.ts`
- The consumer call in `packages/analyzer-core/src/template/analysis.ts`

The extractor resolves tagged-template tag identities, static segments and expression ranges so core can construct HTML/CSS documents and run consumer-side rules and editor features. These records describe component usage, not component API.

**Performance behavior to preserve**

Extraction resolves repeated tags once, caches records per snapshot and registers expression nodes during the existing AST traversal. Core reuses parsed documents across snapshots.

**Required end state**

Core owns template DTOs, extraction and caches while using the same leased program and checker as discovery. Moving the code must preserve batching, exact source ranges, tag resolution and expression-node registration. Discovery public declarations must no longer expose template extraction.

**Regression coverage**

Keep nested templates, aliases, raw/cooked segments, UTF-16 ranges, repeated-tag reuse, snapshot isolation and document-cache tests. Assert equivalent records and lookup counters before and after the move.

## BD-2: Discovery classifies template edits

**Current code**

- `packages/cem-analyzer-ts7/src/templates/method-edit.ts`
- `observedEdits` in `packages/cem-analyzer-ts7/src/session/supplied.ts`
- Template-edit relocation in the registration and registry helpers

`observedBindingEdit` examines tagged templates and uses old and new checkers to prove that an edit cannot change the tag result. This analysis exists to retain discovery evidence during editor typing; it does not produce component metadata.

**Performance behavior to preserve**

A verified static or simple substitution edit avoids full indexing, dependency work and unrelated enrichment while relocating current source ranges.

**Required end state**

The template-aware classification belongs to core or the editor-analysis layer. Discovery may accept a neutral, verified edit/relocation description for API evidence, but must not inspect tagged templates or their call signatures itself. The classification must use the same predecessor and successor checkers as the rest of the operation.

**Regression coverage**

Keep the observed static-name, interpolation, ambiguous-signature, nested-template, cancellation and source-relocation scenarios. Assert retained record identities and unchanged-work counters in addition to fresh-discovery equivalence.

## BD-3: Discovery performs assignability checks

**Current code**

- `SnapshotSemantics.isAssignable` in `packages/cem-analyzer-ts7/src/semantics/snapshot-semantics.ts`
- Public `DiscoverySession.isAssignable` delegation in `packages/cem-analyzer-ts7/src/session/session.ts`
- `RegistrySemantics` delegation in `packages/analyzer-core/src/semantics.ts`
- Mixin verification through `checker.isTypeAssignableTo` in `packages/cem-analyzer-ts7/src/recovery/mixin.ts`

The public operation answers a consumer-use question. The internal mixin operation also performs a type-compatibility verdict, even though its result supports component recovery.

**Performance behavior to preserve**

The [bundled-mixin check](../packages/cem-analyzer-ts7/src/recovery/mixin.ts) uses the consumer project's TS7 checker to verify the base constraint. Positive and negative proofs expire on relevant declaration changes, no native symbol crosses a checker lease, and ordinary template edits do not reread installed artifacts.

**Required end state**

Core or another semantic owner performs assignability within one captured snapshot. `SnapshotAccess` already exposes the checker and reference resolution needed by core. Member type retrieval remains in discovery.

The bundled-mixin proof must be supplied by that semantic owner through an explicit contract, moved outside discovery, or omitted. It must not be replaced with an approximate structural check.

**Regression coverage**

Preserve same-project and same-snapshot validation, read/write/signature handle kinds, successor eligibility, cancellation, reader retention and stale-reference rejection. Keep equivalent bundled-mixin positive and negative fixtures and verify that recovery does not trigger eager recollection.

## BD-4: Discovery owns analyzer-wide tracing

**Current code**

- `packages/cem-analyzer-ts7/src/work.ts`
- Tracing exports from `packages/cem-analyzer-ts7/src/embedded.ts`
- Core imports of `withAnalyzerWork`, `bindAnalyzerWork`, `checkConsumer`, `countWork` and `readProgramSource`

The module owns process-wide `AsyncLocalStorage` and counters for discovery, template analysis and editor operations. This makes the component-discovery package the owner of analyzer-wide ambient state.

**Performance behavior to preserve**

Untraced operations are close to no-ops. Nested and overlapping operations retain independent attribution, editor callbacks can join the initiating batch, and path/decision history remains bounded. Centralized source and metadata accounting must not wrap program objects or modify TypeScript prototypes. Instrumentation once introduced a transitive dependency on discovery in [`SnapshotSemantics`](../packages/cem-analyzer-ts7/src/semantics/snapshot-semantics.ts). Passing the source reader through the constructor removed that dependency.

**Required end state**

Core owns `AnalyzerWork`, `AsyncLocalStorage`, callback binding and consumer accounting. Discovery receives a narrow observer through its context or operation options, with a no-op default for standalone use. A separate neutral instrumentation package is an alternative; discovery must not import `analyzer-core`.

**Regression coverage**

Verify overlapping, nested, failed and cancelled traces, bounded history, unchanged counter names and no-op standalone collection. Public discovery declarations must no longer export analyzer/editor tracing policy.

## BD-5: Cold-only template admission lives in the VS Code host

**Current code**

- `possibleMarkup` in `packages/vscode-extension/src/host/feature-startup.ts`
- Runtime imports of `typescript/ast` and `typescript/ast/scanner` in that module

During [window restoration](research/2026-12-21-editor-invalidation-decisions.md#when-a-suggestion-can-arrive-before-diagnostics) or another cold start, the TypeScript token scanner decides whether a first provider request may wait for startup when no verified template range exists. It cannot authorize completion or navigation for a lookalike tag, and warm requests retain the existing range check. This lexical check places TypeScript template-literal parsing in the extension host.

The new runtime imports also make the extension directly consume TypeScript while `typescript` is declared only in `devDependencies`. Bundling includes the implementation, but the dependency classification no longer reflects the source-level runtime use.

**Performance behavior to preserve**

Admission remains synchronous and text-only, scans only up to the requested offset and creates no TS7 program, checker or RPC. Startup timing includes this scan. Cancellation, the five-second startup bound, document identity and save-only deferral remain unchanged.

**Required end state**

Core exposes a conservative synchronous lexical helper through its public markup utilities, following the precedent of [`isMarkupCompletionName`](../packages/analyzer-core/src/template/markup-features.ts). The extension delegates cold admission to that helper without creating a program. Moving the helper removes the extension's direct TypeScript runtime imports. The helper must not recognize Lit or authorize a provider result.

**Regression coverage**

Cover nested templates and substitutions, unterminated literals, plain TypeScript positions, lookalike tags, cold and warm requests, cancellation and restored windows. Assert no additional TS7 requests and compare cold-start latency and work counters. Keep the installed reload and first-interactive-query checks.

## Coordinated remediation checklist

1. Create one OpenSpec change covering `ts7-component-discovery`, `component-registry`, `lit-template-analysis`, `editor-host-orchestration`, `vscode-lit-analysis` and `package-testing`. Record the intentional contract changes and the performance invariants above.
2. Design the moves together so extraction, edit classification, semantic checks, cold admission and tracing continue to use one leased program and one publication boundary. The cold lexical helper remains program-free.
3. Add package-boundary checks for forbidden discovery exports and imports and for TypeScript parsing inside the extension host before removing the implementations.
4. Run build, typecheck, lint, format check, discovery/core tests and real Extension Development Host tests.
5. Run paired performance comparisons against the pre-refactor revision, including template edits, large projects, editor discovery and cold first requests. Compare latency together with RPC, source-read, indexing, resolution and recollection counters.
6. Update the architecture and accepted specifications only after behavioral and performance validation. Remove each resolved entry from this document; remove this document when no deviations remain.

Use the commands and thresholds in `.agents/docs/tooling.md` and `.agents/docs/performance.md`. Keep benchmark output and timings out of version control.
