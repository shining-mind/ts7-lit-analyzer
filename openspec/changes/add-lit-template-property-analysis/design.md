# Design

## Context

`analyzer-core` owns template analysis but cannot access TypeScript APIs directly. The engine already owns TS7 programs, checkers, snapshots, semantic handles, overlays, project references, and cancellation. `RegistrySession` composes discovery results but does not yet forward tagged-template extraction or expression-type queries. Lazy member queries require prior enrichment.

The legacy analyzer's useful model is a virtual HTML document plus Lit part records. Its constant-offset mapping and `ts-simple-type` conversion are not suitable for cooked template text or real TS7 semantics. Modern `@lit-labs/analyzer` confirms the parse5/part-model direction, but consumes in-process TypeScript 5 nodes and cannot consume remote TS7 nodes.

See the [proposal](./proposal.md) and the [template](./specs/lit-template-analysis/spec.md), [discovery](./specs/ts7-component-discovery/spec.md), and [registry](./specs/component-registry/spec.md) contracts.

## Goals / Non-Goals

**Goals:**

- Keep TS7 as the only TypeScript parser and semantic authority while returning serializable template records.
- Make source mapping explicit and testable independently of HTML parsing and checker operations.
- Reuse one immutable parsed-template model for local diagnostics and position-based feature DTOs.
- Support expression-only property, boolean-attribute, and event-listener checks without introducing a general rule system.
- Avoid analysis-state publication when a run is cancelled or its snapshot is superseded.
- Keep extraction and semantic request counts measurable without enabling instrumentation in normal host operation.

**Non-Goals:**

- Reproduce Lit runtime rendering, execute the `html` tag, or expand static literals.
- Add ordinary attribute bindings, mixed-value rules, directives, a configurable rule registry, or host providers/transport.
- Add incremental HTML parsing, native parser dependencies, or a second editor-oriented HTML parser.
- Query arbitrary historical snapshots on demand; already returned results remain immutable, while new operations use the current snapshot.

## Decisions

### 1. Extract generic tagged templates in the engine and classify Lit in core

Add an engine operation returning records shaped conceptually as:

```text
TaggedTemplateRecord
  projectId, snapshotId, fileName, range
  tag: { range, text, declaration?: DeclarationEvidence }
  staticSegments: [{ rawRange, rawText, cookedText? }]
  expressions: [{ range, interpolationRange }]
```

The host requests analysis only for currently open project-owned source files; open-file tracking and stale-publication rejection on close remain host responsibilities. The template-analysis facade does not scan the project for templates, and both the facade and engine reject third-party dependency sources, including `node_modules`, even when opened or explicitly requested. The engine traverses each accepted project `SourceFile` once. Closed project and dependency sources still participate in discovery, project-reference redirection, and member-type resolution, but their render implementations are never template-analysis inputs. Raw text comes from template literal `rawText`; cooked text comes from the corresponding template `text`. An unavailable cooked value remains explicit and makes semantic HTML analysis incomplete.

For each identifier or property-access tag, the engine calls `getSymbolAtLocation`. If the symbol has `SymbolFlags.Alias`, `getAliasedSymbol` follows the complete alias chain; unresolved aliases are detected with `isUnknownSymbol`. Canonical declaration evidence is derived from the final symbol's declaration, package identity, and export name. It is not derived from the local identifier text.

Core accepts the canonical `html` declaration whose package identity is `lit-html`, plus the distinct static `html` wrapper declared by `lit-html/static.js`. Declaration module identity keeps the two variants distinct. Consequently all of these converge on the appropriate identity:

```text
import {html as h} from 'lit'                 -> lit-html/html
import * as lit from 'lit'; lit.html          -> lit-html/html
barrel renamed re-exports                     -> lit-html/html
import {html} from 'lit/static-html.js'       -> lit-html/static.js/html
import {html as h} from 'lit-html/static.js'  -> lit-html/static.js/html
```

An unrelated local `html` function does not match. The engine remains generic; the Lit-specific canonical-name policy stays in core. Static templates use ordinary virtual documents only when every expression is proven through its real checker type not to be Lit `StaticValue`. Classification follows canonical declarations through aliases, type-parameter constraints, conditional-type base constraints, heritage, unions, and intersections; an unconstrained type parameter is conservatively uncertain. Direct or indirect `literal`/`unsafeStatic` values are never expanded: any region whose markup may depend on one is explicitly incomplete. As a conservative first step, one uncertain static expression suppresses semantic verdicts throughout that template document because unknown text can change comment, raw-text, and element boundaries; completion, hover, and definition are suppressed there as well, while nested Lit templates retain independent documents and analysis. The pinned-TS7 probe must verify the type/declaration operations needed for this classification.

**Alternatives:** textual `html`/`css` matching is cheaper but rejects aliases and produces false positives. Returning every tag without declaration evidence would push TypeScript semantics into core. Depending on `@lit-labs/analyzer` would introduce a second, incompatible TypeScript AST model.

#### Separate discovery roots from template inputs

Standalone discovery accepts an explicitly configured package entrypoint in both eager and lazy modes. The scope check must distinguish this root from an arbitrary path into an installed package. Consumer discovery continues to derive dependency entrypoints from project imports. Scope reconciliation must retain configured discovery roots even if the template source filter excludes them.

Validate project ownership at the template boundary, including direct extraction before the first lazy scope. Use the same rule for later requests against an existing scope. Reject a dependency template without initializing a rejected scope or changing a previously collected public API. Template analysis and cold direct extraction request `projectSourcesOnly` when entering lazy scope. Generic discovery accepts a package path only when explicitly configured as a standalone root. Scope reconciliation retains the graph roots independently of template membership.

### 2. Build virtual HTML and a segmented map before invoking parse5

A virtual-document builder interleaves cooked static segments with deterministic expression markers. A template-specific marker prefix plus expression index is checked against all static segments and changed on collision, so user text cannot be mistaken for an interpolation. Marker generation needs no randomness and tests can assert stable output.

The preparer records Lit expression positions while constructing markers: child, attribute-value, and element positions. For bound attributes it retains the original raw name separately from the HTML parser's normalized name. The semantic consumer supports expression-only property, boolean-attribute, and event-listener values with exact name ranges excluding `.`, `?`, and `@`. A single-expression modifier is expression-only with or without quotes, matching Lit's empty static segments around its marker. Mixed values contain additional static text or multiple expressions. Ordinary attributes, mixed values, child bindings, and element bindings remain structural or incomplete.

The source map is an ordered segment table rather than a per-character array:

```text
one-to-one static run: virtual range <-> raw source range
cooked escape:        virtual range  -> enclosing raw escape range
omitted raw text:     raw range      -> virtual insertion boundary
interpolation marker: virtual range  -> interpolation + expression ranges
```

A joint raw/cooked walk groups ordinary runs and handles ECMAScript template escapes, CRLF normalization, and line continuations. A `\uXXXX` escape consumes exactly one cooked UTF-16 code unit, including an individual surrogate; `\u{...}` consumes the length of its decoded code point. Binding names that cross cooked escapes retain an enclosing raw source range instead of silently losing semantic evidence. Binary search locates segments. All ranges use UTF-16 code units; line/column conversion stays in hosts. Mappings carry an exact/enclosing/boundary kind so future edit features cannot mistake an enclosing mapping for an edit-safe one. An unquoted expression marker immediately before `/>` receives a mapped virtual space, matching Lit's marker preparation without changing source offsets.

A single-pass lexical scanner tracks text, complete comment/doctype delimiters, RCDATA/RAWTEXT, start tags, attribute names, and quoted/unquoted values. Marker preparation uses the same state as fallback recovery and completion: quoted `>` does not close a tag, `<` in ordinary text does not open one, and comments never produce bindings or completion. Parse5 supplies canonical casing for complete elements; the scanner retains same-tag attributes for incomplete ones. RCDATA/RAWTEXT closing tags are matched incrementally against `/` plus the current tag name, with early rejection of false suffixes and no growing-string lowercase conversion. A mismatching `<` is reconsidered as the start of the next closing candidate in the same pass; only HTML whitespace, `/`, or `>` can follow a fully matched name, and `/` at the start of an attribute value begins an unquoted value rather than marking the element self-closing. Fallback recovery reads the current attribute token instead of applying a regular expression to the whole prefix, keeping adjacent markers linear.

Nested Lit templates are found by the TS7 traversal and receive independent virtual documents. The outer virtual document contains only their interpolation marker.

**Alternatives:** legacy constant offsets do not represent cooked/raw differences. `@lit-labs/analyzer` offset adjustment still has incomplete line/column handling and does not provide the required reversible segment model. Using raw HTML would make escape behavior diverge from runtime template strings.

### 3. Use parse5 once per changed template and retain original binding evidence

Pin an eligible parse5 8.x version in `analyzer-core` and parse the virtual fragment with source locations. Parse5 supplies tolerant HTML5 structure, elements, and locations; the preparer and source map supply expression identities, original property casing, and exact source ranges.

The resulting immutable `LitTemplateDocument` owns virtual text, source-map segments, elements, parts, and explicit parse issues. Element ranges are virtual-HTML offsets; binding name and expression ranges are original-source offsets, and public mapping utilities convert between the coordinate spaces. Diagnostics and completion/hover/definition query this same model. Current cache entries are keyed by project, snapshot, file, and template identity. On a successor snapshot, the facade compares newly extracted records with retained entries: an exactly unchanged record, including its source ranges, may attach the same immutable document to the new snapshot; changed or shifted records are rebuilt. Reused documents are stamped with the latest published snapshot so retention measures last use rather than creation. Reuse never carries semantic results or TypeScript handles across snapshots. An edit in another file can therefore retain consumer HTML while still rerunning checker operations, and an edit before a template conservatively rebuilds it when absolute ranges shift. Old snapshots and returned results are never mutated.

`vscode-html-languageservice` is deferred until formatting or auto-close work demonstrates a need. `htmlparser2` advertises lower parser overhead but takes HTML5 shortcuts; no local measurement justifies trading correct tree construction before TS7 transport costs are known. Tree-sitter adds packaging complexity without removing semantic requests.

### 4. Do not depend on Lit's private SSR helper

`lit-html/private-ssr-support.js` is present in package `exports`, so it is technically importable. Its source explicitly marks `_$LH` `@private` and warns `END USERS SHOULD NOT RELY ON THIS OBJECT`; `_getTemplateHtml` is therefore an internal contract, not a supported public analyzer API.

The change independently implements the required marker preparation and does not add a `lit-html` runtime dependency. Behavior is pinned with expression-position fixtures rather than by calling private Lit helpers. This avoids internal-API upgrades, minified/private-name coupling, and an unnecessary runtime package in core.

**Alternative:** importing `_getTemplateHtml` would reuse Lit's state machine and reduce initial code, but would make correctness depend on an explicitly unsupported contract. If a supported public template-preparation API becomes available later, the virtual-document builder can be replaced without changing analysis contracts.

### 5. Compose a template-analysis facade over the existing registry session

Add additive forwarding for tagged-template extraction and expression type queries to `RegistrySession`. A separate `TemplateAnalysisSession` owns template parsing, per-snapshot caches, local binding checks, and property feature queries; registry indexing and component semantics remain in `RegistrySession`.

An analysis run follows this sequence:

1. Accept only a host-selected currently open project-owned source file, reject dependency sources, capture the current registry snapshot/generation, and ensure the requested file is in lazy scope when necessary.
2. Extract tagged-template records and parse recognized Lit templates.
3. Resolve required tag entries and explicitly `enrich` only their declaration IDs in lazy mode.
4. Resolve source expression types and member types using current semantic references. Use array/batch checker overloads where the pinned TS7 client supports them.
5. Run local property/boolean assignability and event-callability checks for supported expression-only parts, and construct host-neutral results with canonical declaration evidence.
6. Before cache/result publication, confirm cancellation and that the registry's current snapshot/generation still matches the captured run.

A concurrent update can make individual operations reject through semantic-reference validation or can invalidate the final generation check. No partially mixed run becomes current. Returned results are immutable; subsequent overlays produce fresh results rather than mutating prior diagnostics.

The existing diagnostic contract gains its missing file/range/severity data while retaining `source` as the diagnostic ID. Completion, hover, and definition DTOs contain only serializable host-neutral data and UTF-16 offsets. Completion targets a property-name suffix in the current open start tag, including an unfinished tag, and filters existing properties only on that concrete element. Lazy enrichment includes components needed by positional property features even when their binding shape is ineligible for diagnostics. Core registers no providers and emits no CLI, LSP, or VS Code messages. Hosts own offset/position conversion and delivery in #24/#25. Unknown or incomplete semantics populate analysis issues, not binding diagnostics.

Every feature operation captures its analysis result and registry view across awaits, checks cancellation on cached and early-return paths, and validates the final current view before returning a DTO. Enrichment may advance generation within the same snapshot, but a snapshot change invalidates the operation. Expression handles are snapshot-bound and interned separately by checker `Type` within one snapshot, so repeated queries do not grow the store and cannot inherit member successors. Only collected member/query handles may register successor transitions for structurally reused records. Project-source admission uses the current TypeScript program's complete source-file set, including imports and triple-slash references rather than only the module graph. Before lazy initialization, synchronous admission reports unknown and directs callers to asynchronous validation instead of returning false exclusion. The initial configuration-root program is retained for the first validation or scoped request and then reused for direct extraction and scope construction. A versioned lease protects the initial program until all readers finish. The session keeps the last validated membership separately so retiring a program during a cancelled change preserves the committed source-file set. Only a current lease may publish a validation result.

Initial scopes and overlay mutations each run in call order. A first scope waits for pending mutations. Cold validation and extraction wait for both queues and recheck state after waking. Mutations never wait for the initial scope queue, so an edit can invalidate a cold builder already in flight without a cycle. After the first publication, scope expansion and overlay edits share a single mutation queue. This prevents a slow expansion from replacing an edited snapshot with an outdated graph. Validation and direct extraction wait for pending edits before checking membership. An earlier validation reader keeps its lease while the graph uses an independent snapshot. Otherwise the graph reuses the initial snapshot. The final cancellation and version checks, ownership transfer, and scope publication run synchronously before releasing the lease.

Overlay removal checks for a matching overlay when its turn arrives. Removing an absent overlay is a no-op, while an explicit empty update still advances the generation. Cold edits prepare a private map and retire the old program before committing content, membership invalidation, and generation together.

Discovery checks cancellation immediately before publishing a scope or overlay change. An abort before publication rejects with the signal's reason and leaves the previous state and registry view intact. Once the new state is current, discovery returns its result through cleanup and the registry applies that result even if the signal fires during the handoff. A second abort check in the registry could otherwise report failure while the next collection exposes the edit. Read-only operations retain their cancellation checks. Hosts still discard superseded results independently.

When a lazy scope includes non-root files, an edit may remove the only import of a scoped file. In that case the session rebuilds from the configured roots and filters the requested graph roots against the current TypeScript program before graph expansion. This avoids turning a removed import into a permanent program root. The registry prunes its scope only on successful publication. Unaffected module resolutions remain reusable on updates. Scopes containing only configured roots skip the extra source-file query.

### 6. Keep binding checks local and attribute conversion honest

The property check is direct checker assignability to the member's write type. Ordinary writable fields use the collected member type; non-generic asymmetric accessors use the setter parameter type from the same checker and snapshot, while hover continues to display the read type. The public TS7 API exposes no instance-aware write-type substitution, so generic accessor write targets are explicitly unavailable rather than approximated from type parameters or getter types. Getter-only and `readonly` members are likewise unavailable write targets. Collection computes the readonly flag once per member and passes it to write-type resolution. Unavailable or erroneous read/write member types make only the affected binding incomplete. The boolean check intentionally reproduces legacy `boolean | null | undefined` source policy and a boolean-compatible target for expression-only `?name=${value}` bindings; this is documented as stricter than Lit's runtime, which applies truthiness through `toggleAttribute`. Boolean-compatible type-parameter constraints and intersections follow the same local policy. An unconstrained source parameter is incomplete, while an unconstrained target is `incompatible-target` because it lacks a proven boolean-compatible target constraint. The event check accepts callable types, objects with callable `handleEvent`, explicit `any`, and Lit-compatible nullish removal; it emits `no-noncallable-event-binding` only for checker-proven incompatible shapes.

Before local checks, the Lit strategy classifies canonical `DirectiveResult`, `noChange`, and `nothing` values through checker symbols, including unions and type-parameter constraints containing them, with path-local cycle detection and incomplete unconstrained parameters. Sibling branches may share a constraint without being classified as recursive. Error types are rejected before checking the shared `any` flag. These values produce explicit unsupported/incomplete analysis rather than fabricated assignability or callability diagnostics: directive execution is outside the slice, `noChange` skips a commit, and `nothing` has binding-specific runtime behavior. Mixed event values, directive execution, event payload signatures, and `CustomEvent.detail` checking remain unsupported.

These are fixed local checks, not a configurable rule engine: no rule registry, `rules` configuration, suppression, strict-mode mapping, or code actions are added. The generic collector and discovery session do not own Lit binding policies. `getTemplateBindingSemantics(framework)` dispatches to the built-in framework strategy, and `LitFrameworkStrategy.templateSemantics` owns static-value uncertainty, boolean compatibility, and event-listener compatibility. The collector only resolves generic snapshot-scoped types. A broader separation of generic snapshot-checker operations from component collection is follow-up #39.

Ordinary attribute-binding analysis is deferred. Legacy `lit-analyzer` compares the property type with source values using its own string-coercion heuristics and does not model custom converters in `no-incompatible-type-binding`; its separate property-configuration rule merely skips custom converters. Reproducing that behavior as checker assignability would be misleading. A follow-up must first retain Lit `type` and converter metadata in discovery, then model supported default converters explicitly. A custom converter MUST NOT trigger default-conversion assumptions: either its real checker-derived result semantics are available or analysis is explicitly incomplete. No synthetic AST nodes or documentation type text are acceptable substitutes.

### 7. Measure transport and bound repeated template work

Focused tests and an instrumented integration probe SHALL distinguish virtual-document construction, HTML parsing, tag-symbol resolution, expression/member type queries, and assignability request counts. Instrumentation remains opt-in through existing session timing controls.

Use TS7 array overloads such as batched symbol/type lookups where verified on the pinned beta. Per-template caching remains the cross-snapshot HTML optimization. Within document construction, fallback attribute recovery examines only the current open start tag, ordered mappings are located by binary search, and child owners are assigned through an ordered traversal rather than repeated full-list scans. Extraction caches each tag symbol's resolution promise and seeds the snapshot's exact-range index with expression nodes already discovered during AST traversal; arbitrary ranges retain the generic on-demand index path. Streaming HTML, tree-sitter, and broader checker batching (#34) are separate decisions unless measurements demonstrate a blocker in this vertical slice.

## Risks / Trade-offs

- **Raw/cooked mapping errors can shift diagnostics or features** → Table-driven tests for ordinary runs, every supported escape family, CRLF, non-BMP Unicode, omitted segments, multiple interpolations, and nested templates; no edit operation is introduced by this change.
- **Independent marker preparation can drift from Lit behavior** → Cover documented expression positions and malformed/incomplete inputs, reject uncertain shapes explicitly, and recognize static tags without evaluating or expanding `StaticValue` expressions.
- **Canonical tag resolution adds checker requests** → Resolve only identifier/property-access tagged templates, batch symbols where possible, and record request counts; never fall back to name-only identity for performance.
- **Parse5 recovery can create implicit nodes or lose malformed attribute locations** → Ignore implicit elements without source evidence and rely on preparer/source-map binding evidence; report unresolved regions as incomplete.
- **A snapshot update during analysis can invalidate partial work** → Validate semantic references and captured generation before publication, with deterministic tests for cancellation and supersession.
- **The facade adds methods to the registry session** → Keep them additive forwarding operations and isolate parsing/analysis in separate collaborators rather than expanding registry responsibilities.

## Migration Plan

Introduce engine records and forwarding, then core virtual documents and analysis. Verify discovery and registry cancellation together. Callers must treat a successful mutation as committed even if the signal fired before the promise settled. Restore standalone lazy discovery of explicit dependency roots before acceptance. CLI and editor orchestration remain unchanged. Pin parse5 according to the workspace dependency-age policy and update the lockfile with the normal workspace command.

The template facade, template modules, and parse5 dependency can be removed independently of the discovery fixes. Keep the engine and registry commit rules aligned on rollback. No data or configuration migration is required.
