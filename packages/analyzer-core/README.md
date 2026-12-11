# analyzer-core

This package provides the host-independent component registry shared by the CLI and editor hosts. It consumes `cem-analyzer-ts7` through its public session API, indexes the engine's component records, and delegates TypeScript semantics to the engine. It does not collect components independently or access the TypeScript AST.

The registry's identity, completeness, and semantic invariants are described in the [component registry design guide](../../docs/component-registry.md); package boundaries are described in the [architecture guide](../../docs/architecture.md).

## Public surface

The package entry point exports:

- immutable `RegistryView` indexes and lookup helpers;
- checker-backed `RegistrySemantics` over snapshot-scoped semantic references;
- eager and lazy single-project `RegistrySession` interfaces and `createRegistrySession`;
- `TemplateAnalysisSession` for per-open-file analysis and serializable diagnostics;
- host-neutral property completion, hover, and definition DTOs with UTF-16 offsets and canonical declaration evidence;
- virtual-template construction, Lit document parsing, expression markers, and bidirectional source-position mapping utilities;
- adopted discovery, component-record, provenance, tagged-template, and overlay contracts from `cem-analyzer-ts7`.

The exported TypeScript declarations are the API reference. This guide does not duplicate individual method signatures. Core returns data only: CLI formatting, VS Code provider registration, LSP messages, and native-preview transport belong to their host integrations. The current binding diagnostics are fixed local checks, not a configurable rule registry or general rule-parity claim.

## Template documents and source mapping

Lit template analysis uses cooked static segments and collision-resistant expression markers to build virtual HTML. Parse5 supplies tolerant HTML structure and virtual source locations; the analyzer retains original property casing and exact binding-name ranges separately from HTML's normalized attribute names. `LitElementRecord` ranges use virtual-HTML UTF-16 offsets, while binding name and expression ranges use original TypeScript-source offsets. Hosts use `mapSourcePosition` and `mapVirtualPosition` when converting between these coordinate spaces. Incomplete markup and unavailable cooked text produce explicit issues rather than semantic success.

The segmented map uses UTF-16 offsets and distinguishes four mapping kinds:

- `exact` — an ordinary one-to-one run with exact positions in both directions;
- `enclosing` — cooked text, such as an escape or normalized CRLF, maps to its enclosing raw source range and is not edit-safe evidence;
- `boundary` — omitted raw text, such as a line continuation, maps to a virtual insertion boundary;
- `interpolation` — a virtual marker identifies both the original `${...}` extent and its nested expression range.

Parsed template documents are immutable. A successor snapshot may reuse a document only when its complete extraction record and absolute source ranges are unchanged; changed or shifted records are rebuilt. Semantic checks never reuse old checker handles or results through this document cache. History is bounded by `TemplateAnalysisOptions.retentionBound` (one previous snapshot by default). Reused entries are stamped with the latest published snapshot, and entries unused within the retention window are evicted after publication.

Static Lit HTML tags are recognized without evaluating or expanding `literal` or `unsafeStatic`. A possible static substitution makes the affected semantic region incomplete. Ordinary attribute conversion and mixed/directive bindings remain outside the current slice.

Lit exports `lit-html/private-ssr-support.js` through package `exports`, but `_getTemplateHtml` belongs to the explicitly private `_$LH` contract and warns consumers not to rely on it. It is an internal Lit implementation detail, not a supported public analyzer API; this package implements marker preparation independently.

## Session controls

A session composes discovery results into successive registry views. Multi-project routing, open-file tracking, scheduling, and residency remain host responsibilities.

- Operations accept the engine's host-neutral `DiscoveryOperationOptions`. An aborted operation rejects and leaves the current view usable; cancellation is logical rather than native request termination.
- `removeOverlays` produces a successor view from configured or filesystem content after unsaved overlays are removed.
- Timing is disabled by default. `getTimingInfo` and `resetTimingInfo` forward the engine's serializable diagnostic measurements; the core does not interpret them or create parallel semantic data. Instrumented views also expose `moduleResolutionFallbackCount` for the graph work backing the current result; uninstrumented views omit it. Hosts decide when to enable collection.

## Validation

Package-local unit tests cover registry behavior. `tests/registry-integration.test.ts` exercises the public session against the shared webcomponents fixture, including re-export identity, unsaved dependency overlays, assignability, and lazy enrichment.
