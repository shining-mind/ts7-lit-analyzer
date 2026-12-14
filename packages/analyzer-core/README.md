# analyzer-core

This package provides a host-independent component registry and Lit template analysis. It owns one TS7 client per project session. It embeds `cem-analyzer-ts7` for public API discovery and uses the same final program and checker to validate template usage.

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

## Migrating binding consumers

The discovery and registry sessions no longer expose `getTemplateBindingSemantics`. Use the existing `createTemplateAnalysisSession(registry)` factory with a session created by `createRegistrySession`. The core still exports `BooleanBindingCompatibility` and `EventListenerCompatibility` as types. The binding policy and native checker remain internal.

```ts
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '@ts7-lit-analyzer/analyzer-core';

const registry = await createRegistrySession({
  mode: 'consumer',
  configFileName: 'tsconfig.json',
  eagerness: 'lazy',
});
try {
  const templates = createTemplateAnalysisSession(registry);
  const result = await templates.analyzeFile('src/main.ts');
  console.log(result.diagnostics);
} finally {
  await registry.dispose();
}
```

Keep the registry open while using the template session. Each analysis holds a read lease through its last checker request. Enrichment can advance the generation on the same snapshot. A result reports the generation used for checking. A competing refresh or replacement prevents publication. Retry against the current view. Disposal rejects new operations and waits for pending readers.

For standalone component discovery, keep using `createDiscoverySession(options)` from the engine root. An owner that already manages a TS7 client can import `ProjectContext` and `createEmbeddedDiscovery(options, context)` from `@ts7-lit-analyzer/cem-analyzer-ts7/embedded`. Detaching discovery leaves cleanup to `context.dispose()`. Input mode and eagerness are independent of ownership.

## Template documents and source mapping

Lit template analysis uses cooked static segments and collision-resistant expression markers to build virtual HTML. Parse5 supplies tolerant HTML structure and virtual source locations; the analyzer retains original property casing and exact or explicitly enclosing raw binding-name ranges separately from HTML's normalized attribute names. `LitElementRecord` ranges use virtual-HTML UTF-16 offsets, while binding name and expression ranges use original TypeScript-source offsets. Hosts use `mapSourcePosition` and `mapVirtualPosition` when converting between these coordinate spaces. Incomplete markup and unavailable cooked text produce explicit issues rather than semantic success.

The segmented map uses UTF-16 offsets and distinguishes five mapping kinds.

- `exact` — an ordinary one-to-one run with exact positions in both directions.
- `enclosing` — cooked text, such as an escape or normalized CRLF, maps to its enclosing raw source range. These ranges are read-only.
- `boundary` — an omitted line continuation or a synthetic HTML separator has zero width on one side of the mapping.
- `interpolation` — a virtual marker identifies both the original `${...}` extent and its nested expression range.
- `static-name` — a proven HTML element name maps to the original interpolation and its expression. The projected name is read-only.

Parsed template documents are immutable. A successor snapshot may reuse a document only when its extraction record, absolute source ranges, language, resolved names and uncertainty are unchanged. Semantic checks never reuse old checker handles or results through this document cache. History is bounded by `TemplateAnalysisOptions.retentionBound` (one previous snapshot by default). Reused entries are stamped with the latest published snapshot, and entries unused within the retention window are evicted after publication.

In a static Lit HTML tag the core can project an entire element name from a canonical substitution-free `literal` used directly or through one same-file `const`. Parser locations must confirm the complete name and matching boundaries. The protected name retains its expression index. The resulting element uses the same registry as ordinary HTML, including explicit aliases. A mutable variable, receiver, lookalike, ordinary string in a name position, raw-text transition or `unsafeStatic` remains uncertain. An unproven static substitution suppresses semantic verdicts throughout the affected document because comment, raw-text, and element boundaries may depend on it; completion, hover, and definition are suppressed there as well, while nested Lit templates remain independently analyzable. Ordinary attribute conversion and mixed/directive bindings remain outside the current slice.

Boolean bindings retain the stricter local policy. The source must be boolean-compatible or nullish. All union branches must qualify and one intersection branch suffices. The mapped target must have a boolean-compatible branch. Explicit `any` passes, an unconstrained source is incomplete and an unconstrained target fails. This check is stricter than Lit’s runtime truthiness conversion. Listener checks accept callables, callable `handleEvent` members and nullish values. They do not validate event payloads.

Property checks use setter-aware write types while hover retains read types. Generic accessor write targets are explicitly unavailable because the public TS7 API does not provide instance-aware substitution; getter-only and `readonly` members are also unavailable targets. Canonical `DirectiveResult`, `noChange`, and `nothing` values, including type-parameter constraints, produce explicit unsupported/incomplete issues instead of assignability or callability guesses. Constraint cycles are tracked per recursion path so sibling branches can share a constraint. Erroneous member and `handleEvent` types affect only their own bindings, and collection queries each member's readonly flag once.

A single-pass HTML scanner shares complete comment/doctype delimiters, incrementally matched RCDATA/RAWTEXT closing tags, quote, start-tag, and attribute-value state across marker preparation, fallback recovery, and completion. Interrupted closing candidates reconsider a new `<` without rescanning, closing names accept only HTML delimiters, and an initial value slash remains unquoted content. Completion targets a property-name suffix in the current open start tag, including unfinished tags, filters existing properties only on that element, uses parse5 casing for complete elements, and skips static-uncertain documents. Cached and enriched feature operations reject cancellation and superseded snapshots before returning DTOs. Expression references are interned separately within each snapshot. Source admission uses the complete current TypeScript program, including triple-slash references, and cold validation/extraction reuses one initial program when no reader overlaps scope construction. Initial scopes are serialized, an active validation reader keeps its own snapshot while the graph uses an independent one, and ownership transfer plus state publication is atomic. Initial reads wait for pending overlay changes. Cancellation before commit preserves prior content and membership. After commit the registry returns the applied change even if cancellation arrives during cleanup. Removing the last import of a scoped file drops it from the active scope. Unused snapshots are disposed once after their users finish. Before lazy initialization, synchronous membership for non-root files reports unknown and directs callers to asynchronous validation rather than returning false exclusion.

Lit exports `lit-html/private-ssr-support.js` through package `exports`, but `_getTemplateHtml` belongs to the explicitly private `_$LH` contract and warns consumers not to rely on it. It is an internal Lit implementation detail, not a supported public analyzer API; this package implements marker preparation independently.

## Template languages and documents

Pass `htmlTemplateTags` and `cssTemplateTags` to `createTemplateAnalysisSession` for session-local overrides. Each list accepts exact case-sensitive names such as `view` or `theme.sheet`, including shadowed spellings. Duplicates in a list are harmless. Invalid names and cross-list conflicts fail at creation. Unmatched tags use canonical Lit declarations through aliases, namespaces and re-exports. Selecting HTML for a canonical static tag preserves its safety checks.

`result.documents` contains HTML. `result.cssDocuments` contains immutable CSS documents ordered by source position. A CSS document has `origin` (`tag` or `style`), `fileName`, `templateRange`, a content-only `sourceRange`, `virtualText`, `mappings` and `issues`. Embedded regions reference their HTML parent by template range and `parentElementId`. Offsets in each virtual document start at zero. Source offsets stay absolute and expression indexes stay relative to the original tagged template. The same UTF-16 mapping helpers work for both languages.

Closed HTML `style` bodies support an absent, empty or `text/css` type without a language override. CSS substitutions are opaque even next to units or other expressions. Nested tagged templates have their own documents. Extraction performs no CSS validation, conversion or component enrichment for CSS text.

### Projecting edits

Call `await session.projectEdits(result, document, edits, {signal})` with an original analysis and one of its HTML or CSS documents. Each input is `{range: {start, end}, newText}` in half-open virtual UTF-16 offsets. A successful response contains `{ok: true, fileName, edits}` in ascending original source order. The caller must check the editor version, apply the edits in descending order and reanalyze. The core writes no files. A refusal returns `{ok: false, reason}` without any edits.

An analysis of another file leaves a batch valid while the issuing session, project, snapshot and registry generation stay current. Even same-snapshot enrichment can change the generation. Request a fresh analysis in that case.

Submit local edits wholly inside exact text, including separate edits beside expressions. A batch cannot overlap, split characters or escapes, rewrite protected names, introduce raw escapes, backticks or interpolations, or change embedded style boundaries. Edit style text through its CSS document. Uncertain documents are read-only. This API supplies mapping for future providers. It does not format files or produce fixes.

## Session controls

A session composes discovery results into successive registry views. Multi-project routing, open-file tracking, scheduling, and residency remain host responsibilities.

- Operations accept an optional cancellation signal. Cancellation before publication rejects with the abort reason and preserves the current view. Scope and overlay changes commit when discovery makes the new state current. A later signal cannot undo the change or prevent the registry from returning the committed view. Cancellation does not terminate native requests.
- Lazy `collectScope` accepts explicit standalone package roots for public API discovery. Passing `projectSourcesOnly: true` restricts the requested files to project sources. Template analysis always applies this restriction, including before the first lazy scope is published.
- `removeOverlays` produces a successor view from configured or filesystem content after unsaved overlays are removed.
- Timing is disabled by default. `getTimingInfo` and `resetTimingInfo` forward the engine's serializable diagnostic measurements; the core does not interpret them or create parallel semantic data. Instrumented views also expose `moduleResolutionFallbackCount` for the graph work backing the current result; uninstrumented views omit it. Hosts decide when to enable collection.

## Validation

Package-local unit tests cover registry behavior. `tests/registry-integration.test.ts` exercises the public session against the shared webcomponents fixture, including re-export identity, unsaved dependency overlays, assignability, and lazy enrichment.
