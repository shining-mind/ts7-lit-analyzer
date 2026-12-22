# analyzer-core

This package provides a host-independent component registry and Lit template analysis. It owns one TS7 client per project session. It embeds `cem-analyzer-ts7` for public API discovery and uses the same final program and checker to validate template usage.

The registry's identity, completeness, and semantic invariants are described in the [component registry design guide](../../docs/component-registry.md); package boundaries are described in the [architecture guide](../../docs/architecture.md).

## Public surface

The package entry point exports:

- immutable `RegistryView` indexes and lookup helpers;
- checker-backed `RegistrySemantics` over snapshot-scoped semantic references;
- eager and lazy single-project `RegistrySession` interfaces and `createRegistrySession`;
- `TemplateAnalysisSession` for per-open-file analysis and serializable diagnostics;
- host-neutral markup completion, hover, and definition DTOs with UTF-16 offsets and canonical declaration evidence;
- virtual-template construction, Lit document parsing, expression markers, and bidirectional source-position mapping utilities;
- adopted discovery, component-record, provenance, tagged-template, and overlay contracts from `cem-analyzer-ts7`.

Use `isMarkupCompletionName(text)` to check a bare name without its binding modifier. Pass `'initial'` to test the first character or `'continuation'` for subsequent characters. A matching prefix still needs an eligible markup position.

The exported TypeScript declarations are the API reference. This guide does not duplicate individual method signatures. Core returns data only: CLI formatting, VS Code provider registration, LSP messages, and native-preview transport belong to their host integrations. The built-in checks support session-specific rule levels.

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

On the server entry point, `ServerProject.inputs()` describes the committed program's source names, roots, configuration and project references. These identities include files outside the template selection. Recheck them after refresh. Inferred projects and ambiguous paths require conservative handling. Pass current contributing text in `expected` and deleted paths in `absent` when opening or refreshing. When `expected` includes restored disk text, also supply `metadataOverlays` with just the open documents. This keeps closed tabs out of package metadata recovery. Otherwise the server uses `expected` for both purposes. A synchronization mismatch leaves the committed view and its input evidence intact.

A continuously observing editor can supply `documentEdit` with the committed base snapshot, previous text and every other pending change. It must revoke the operation on any unaccounted input. The supplied program still checks scope, ownership and current contents. After refresh, `observedTransition` on the committed inputs describes semantic impact separately from whether the watched membership stayed the same. A committed lease alone never establishes diagnostic acceptance. Without this evidence the server reconciles the program independently.

A server host can supply `preloadManifests` for eligible open consumers. The
ready callback follows validation of the native program. Its documentation
query reuses the ordinary tagged-template extractor and maps completions and
hover back to the source. It can supply custom element, property, attribute and
event names with available prose before the first discovery commit.

For newly created files, also pass their paths in `verifyRoots`. If an expected path is missing from a configured program, the server client parses its configuration once per candidate to check for new root matches. A match blocks publication until the canonical program contains the expected text.

Use `templates.analyzeFiles(['src/main.ts', 'src/detail.ts'], {signal})` for several consumers in the same project. Both entry points accept an optional abort signal. The batch validates the whole selection before template extraction, prepares the union of lazy component requirements and checks all files against one final generation. A server-backed selection must fit the supplied project scope. File work is bounded during preparation and checking.

Results are immutable and ordered by input. Repeated identical paths share a result. An empty selection leaves the session unchanged. On success, `current()` returns the last input's result and each result can project edits for its own documents. Cancellation, failure and supersession leave prior template publication intact. Registry changes can still make earlier results stale.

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

In a static Lit HTML tag the core can project an entire element name from a canonical substitution-free `literal` used directly or through one same-file `const`. Parser locations must confirm the complete name and matching boundaries. The protected name retains its expression index. The resulting element uses the same registry as ordinary HTML, including explicit aliases. A mutable variable, receiver, lookalike, ordinary string in a name position, raw-text transition or `unsafeStatic` remains uncertain. An unproven static substitution suppresses semantic verdicts throughout the affected document because comment, raw-text, and element boundaries may depend on it; completion, hover, and definition are suppressed there as well, while nested Lit templates remain independently analyzable.

Boolean bindings retain the stricter local policy. The source must be boolean-compatible or nullish. All union branches must qualify and one intersection branch suffices. The mapped target must have a boolean-compatible branch. Explicit `any` passes, an unconstrained source is incomplete and an unconstrained target fails. This check is stricter than Lit’s runtime truthiness conversion. Listener checks accept callables, callable `handleEvent` members and nullish values. They do not validate event payloads.

Property checks use setter-aware write types while hover retains read types. Generic accessor write targets are explicitly unavailable because the public TS7 API does not provide instance-aware substitution; getter-only and `readonly` members are also unavailable targets. Canonical Lit values follow the part semantics below. Constraint cycles are tracked per recursion path so sibling branches can share a constraint. Erroneous member and `handleEvent` types affect only their own bindings, and collection queries each member's readonly flag once.

A single-pass HTML scanner shares complete comment/doctype delimiters, incrementally matched RCDATA/RAWTEXT closing tags, quote, start-tag, and attribute-value state across marker preparation, fallback recovery, and completion. Interrupted closing candidates reconsider a new `<` without rescanning, closing names accept only HTML delimiters, and an initial value slash remains unquoted content. Completion targets a property-name suffix in the current open start tag, including unfinished tags, filters existing properties only on that element, uses parse5 casing for complete elements, and skips static-uncertain documents. Cached and enriched feature operations reject cancellation and superseded snapshots before returning DTOs. Expression references are interned separately within each snapshot. Source admission uses the complete current TypeScript program, including triple-slash references, and cold validation/extraction reuses one initial program when no reader overlaps scope construction. Initial scopes are serialized, an active validation reader keeps its own snapshot while the graph uses an independent one, and ownership transfer plus state publication is atomic. Initial reads wait for pending overlay changes. Cancellation before commit preserves prior content and membership. After commit the registry returns the applied change even if cancellation arrives during cleanup. Removing the last import of a scoped file drops it from the active scope. Unused snapshots are disposed once after their users finish. Before lazy initialization, synchronous membership for non-root files reports unknown and directs callers to asynchronous validation rather than returning false exclusion.

Lit exports `lit-html/private-ssr-support.js` through package `exports`, but `_getTemplateHtml` belongs to the explicitly private `_$LH` contract and warns consumers not to rely on it. It is an internal Lit implementation detail, not a supported public analyzer API; this package implements marker preparation independently.

## Template languages and documents

Pass `htmlTemplateTags`, `cssTemplateTags` and `scssTemplateTags` to `createTemplateAnalysisSession` for session-local overrides. Each list accepts exact case-sensitive names such as `view` or `theme.sheet`, including shadowed spellings. Duplicates in a list are harmless. Invalid names and cross-list conflicts fail at creation. Unmatched tags use canonical Lit declarations through aliases, namespaces and re-exports. Selecting HTML for a canonical static tag preserves its safety checks.

`result.documents` contains HTML. `result.cssDocuments` contains immutable CSS documents ordered by source position. A CSS document has `origin` (`tag` or `style`), `fileName`, `templateRange`, a content-only `sourceRange`, `virtualText`, `mappings` and `issues`. Embedded regions reference their HTML parent by template range and `parentElementId`. Offsets in each virtual document start at zero. Source offsets stay absolute and expression indexes stay relative to the original tagged template. The same UTF-16 mapping helpers work for both languages.

Closed HTML `style` bodies support an absent, empty or `text/css` type without a language override. CSS substitutions are opaque even next to units or other expressions. Nested tagged templates have their own documents. The [stylesheet service](src/template/css-service.ts) validates these documents with `vscode-css-languageservice` and maps results through the original UTF-16 spans. Configure SCSS explicitly. Use `complete`, `hover` and `definition` at source offsets. A local CSS declaration wins over documented custom properties. Other targets require unambiguous source evidence. Receiver queries can enrich a registered component without an HTML use. Variable suggestions use available metadata and do not load the whole registry.

Use `documentColors(fileName)` and `colorPresentations(fileName, range, color)` for the picker. Each presentation has a label and a projected source edit. Only exact, writable literals are eligible. The caller owns document version checks and applying edits.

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

## Rule policy

Use `createTemplateAnalysisSession(registry, {strict: true, rules: {'no-unclosed-tag': 'off', 'no-unknown-event': 'warn'}})`. A session copies its options once. The default or strict [legacy profile](../../docs/parity.md) is selected first. Each override replaces that level with `off`, `warn` or `error`, even for disabled rules. Invalid IDs and levels fail at creation. `no-invalid-css` warns by default and errors in strict mode. See the [CLI migration guide](../analyzer-cli/README.md) for host settings.

Pass `htmlData: [{events: ['ready'], attributes: [{name: 'tenant'}]}, {tag: 'button', attributes: [{name: 'tone', values: ['dark', 'light']}, {name: 'busy', values: 'v'}]}]` in the same options. The session snapshots each `HtmlScope` at creation. Omit the tag for global names. Attributes and tags use HTML case normalization. Explicit events retain case, and `onready` also supplies `ready`. Custom choices preserve exact case for text and expression literals. Only built-in HTML keywords use ASCII case-insensitive matching. An unresolved component mapping keeps its coverage issue even when custom data names the same member. Matching finite text lists merge by union. Any applicable unrestricted text entry opens the list. The reserved `v` models boolean presence. Platform and explicit component constraints take priority. Vocabulary supplies no registry records, imports, checker types or property mappings. Absent names alone do not prove a member is missing.

Static HTML comments containing the standalone token `@ts-ignore` suppress diagnostics for the next explicit sibling element and its HTML descendants. Whitespace and comments can intervene. Nested template documents, declaration checks, coverage issues and editor features remain independent. Only a trusted internal definition can add checks today. Additional definitions share validation, cancellation, snapshot leases, severity, suppression and ordered UTF-16 reporting. There is no public loader or sandbox.

HTML recovery retains parser issues. Self-closing syntax on a non-void HTML element still requires its end tag unless that tag is optional. Foreign self-closing elements and unfinished markup do not trigger this check.

### Adding a rule

1. Create `src/template/rules/<rule-id>/rule.ts` and `rule.test.ts`. [The unknown attribute rule](src/template/rules/no-unknown-attribute/rule.ts) shows a binding visitor. [The slot rule](src/template/rules/no-unknown-slot/rule.ts) also requests lazy metadata.
2. Define the ID, both profile levels and any required metadata. Put the applicability check, diagnostic condition, message and range in the rule. Use `create` for independent visitors that need the current context. Keep mutable state inside that factory so it lasts for one file in one snapshot. Report the document and original UTF-16 range for template findings.
3. Register the definition in [builtins.ts](src/template/rules/builtins.ts). After building, run `pnpm test:rules` from the repository root.

Write one example per entry in `valid` or `invalid`. The [test helper](test/rule-fixture.ts) registers each example as a separate `node:test` test in each discovery mode (eager and lazy). Each test gets a fresh project with only the rule under test enabled.

```ts
testRule('no-expressionless-property-binding', {
  valid: [markup('<input .value=${"ok"}>')],
  invalid: [
    {
      code: markup('<input .[|value|]="text">'),
      message: "Binding 'value' requires an expression.",
    },
  ],
});
```

The `[|...|]` syntax comes from TypeScript FourSlash. The helper strips the markers before analysis and expects exactly one diagnostic covering the marked UTF-16 range. In `.[|value|]`, the range covers `value` and excludes the leading dot. A valid example has no markers and must produce no diagnostics.

The [runner](src/template/rule-engine/runner.ts) dispatches file, configuration, registration, element and binding visitors. A `binding` visitor sees the original part. A `write` visitor runs only after structural checks. A `value` visitor receives [shared semantic facts](src/template/semantics/parts.ts) from the current checker.

Use `syntax`, `directive` or `attribute` for synchronous checks that compete for a single diagnostic. Each returns a finding or `undefined`. The first match in registration order owns the cause even when its level is `off`. For example, a nullish value takes precedence over a boolean or complex attribute mismatch. Muting the nullable rule suppresses its message without relabeling the failure. Keep independent checks in visitors so they can coexist.

The [reporter](src/template/rule-engine/reporting.ts) assigns severity and rule ID, suppresses ignored findings and returns sorted, deduplicated diagnostics. The [test-only rule](test/extra/rule.ts) uses the same path without entering the built-in catalog.

### Targets and conversion

The leased project checker resolves the global `HTMLElementTagNameMap` even with a local shadow. Native writes use the instance property including augmentations and accessible setter parameters. A discovered component member takes precedence, including an unavailable write. The actual component instance supplies inherited DOM members such as `popover`. Missing libraries and conflicting registrations cannot justify a type verdict. A type map alone proves no runtime import.

Only effective reactive mappings supply component conversion. A disabled, state, unresolved or renamed attribute cannot reappear through property spelling. Global attributes can remain independently applicable. [The bounded HTML vocabulary](src/template/semantics/targets.ts) includes global text, class, style, slot, data attributes, known ARIA names, boolean presence, `maxlength` → `maxLength` and `readonly` → `readOnly`. Static text and expressions use case-insensitive HTML keyword sets for input and button `type`, textarea `wrap`, `dir`, `translate`, `contenteditable`, `spellcheck` and `draggable`. Component literal unions retain their own case-sensitive conversion. Other platform spellings and SVG are outside verified coverage. Native events use the project event map. Undocumented custom events and slots are open. Literal slots are compared on direct children only.

| Inbound evidence  | Ordinary attribute behavior                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default or String | Serialize primitives and check proven finite literal membership. Broad strings cannot prove membership.                                                 |
| Number            | Accept numbers and finite numeric text. Reject broad strings and nonnumeric literals by policy because Lit can produce NaN.                             |
| Boolean           | Presence and empty text pass. Use a toggle for dynamic presence. Enumerated ARIA permits boolean serialization.                                         |
| Array or Object   | JSON shape is unverified. Report incomplete coverage.                                                                                                   |
| Converter         | An outbound-only object keeps the default inbound behavior. Unknown, named and custom inbound conversion stays incomplete. Application code never runs. |

A non-boolean toggle target now uses `no-invalid-boolean-binding`. A bad source on a compatible target keeps `no-incompatible-type-binding`. Each failure has one owner even if the corresponding rule is off. Ordinary nullish interpolation commits empty text. A definite `nothing` removes the entire attribute, including mixed segments, clears content, removes a listener or writes checker `undefined` to a property. A sole `noChange` skips the write. Unknown retained segments stay incomplete.

### Directives and declarations

Canonical `classMap` and `styleMap` require one interpolation on their ordinary attribute. Their string output is checked against the receiving conversion. Invalid placement leaves independent name checks active. `live` forwards one argument to a single property, attribute or toggle expression. `ifDefined` maps nullish values to removal. `repeat`, unsafe HTML, SVG and MathML, `templateContent` and `asyncAppend` use child placement. `ref` uses element placement. Only directive placement and arity use the directive rule. A plain element-position number is a type error. Children support primitives, nodes, template results and proven iterable content. For synchronous iterators, the checker follows `Symbol.iterator` and `next` and checks the yielded values, excluding the final return value. A numeric index alone cannot establish iterability. An ordinary user directive can supply a precise update result or a render result under base delegation. Unknown, async or recursive outcomes are incomplete. No user directive is invoked.

In the selected implementation file, invalid literal registration and attribute names are errors. Proven incompatible conversion is a warning by default and an error in strict mode. Visibility is off by default and warns under strict mode. Missing global type definitions are opt-in and limited to TypeScript. The optional missing-import rule follows runtime static edges to registration sites with cycle protection. Type-only imports do not count. Dynamic or unresolved paths can make absence inconclusive. The rule cannot determine execution order or change component availability.

### Declaration coordinates

`DeclarationEvidence.range` covers the complete declaration including decorators and modifiers. Optional `identifierRange` selects its declared identifier in the same source. Both use half-open UTF-16 coordinates for the current snapshot. Anonymous and computed names have no inferred selection. Registration aliases and inherited lookups retain the original declaration. Positions do not participate in identity.

A template session retains at most 16 current semantic file results in least-recently-used order. A successful batch publishes in caller order. Feature hits leave `current()` unchanged. Registry view replacement prevents reuse even for unchanged source text. Disposal releases the entries. Valid caller-held edit projections remain independent of eviction and the parsed document history.

### Markup queries

Use `complete`, `hover` and `definition` on a template session with an admitted file and a UTF-16 offset. Results are immutable data for the current view. Completion labels describe the decoded value. Apply `insertText` as plain source over exactly `range`, without snippet interpretation or additional escaping. Values that cannot be represented safely are omitted. An edit cannot split protected text or change interpolation boundaries. The property-specific query methods remain available.

Hover can expand one direct or array-element string alias with at most 12 distinct literals and a 256-unit UTF-16 detail. Native HTML names, keywords and documentation come from an offline extract of `@vscode/web-custom-data@0.4.13`. Regenerate with `node tests/fixtures/legacy/generate-html-data.mjs` after installing the frozen legacy fixture. The extract retains its MIT notice and is loaded for markup features. Descriptions supply no checker evidence.

Markup definitions return a primary `target` and optional `additionalTargets` with UTF-16 ranges. Code declarations take precedence over named JSDoc tags for classes, properties and attributes. Event listeners prefer the nearest named event documentation and fall back to direct dispatches. Static named slot values resolve against the direct parent. These links preserve source provenance without creating semantic members or attribute conversions.

For component events, discovery records the location of direct `this.dispatchEvent(new …)` calls with literal names. Hover and completion resolve those expressions with the current checker, including inherited dispatches. Conflicting or unavailable event types leave the name and any description available without a type. The event type describes the dispatched object and does not determine listener assignability.
