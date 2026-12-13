# Verification

## Commands

- `pnpm build`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test`
- `pnpm exec openspec validate --all --strict`
- `node openspec/changes/add-lit-template-property-analysis/probes/template-analysis.mjs`

## Requirement and scenario evidence

### Host-safe tagged-template records

- **Static and interpolated templates** — `packages/cem-analyzer-ts7/test/tagged-templates.test.ts` checks static, interpolated, multiple-expression, and exact-range records; its nested-template case contains a throwing expression that is extracted but never executed.
- **No live compiler objects** — the same test performs JSON round trips and deep equality on complete records; `tagged-template-probe.test.ts` records raw/cooked behavior and AST limitations on pinned TS7.

### Open project-file analysis boundary

- **Open project source** — `tests/template-analysis-integration.test.ts` exercises host-selected consumer files through `TemplateAnalysisSession`; open-file tracking itself remains the existing editor-host responsibility. `template-session.test.ts` also verifies project-relative extraction and exact-range semantic lookup.
- **Closed project source** — the referenced-project integration case leaves the declaring source unrequested while using its updated member semantics; only the consumer file yields documents.
- **Opened dependency source** — `packages/cem-analyzer-ts7/test/template-session.test.ts` proves explicit `node_modules` extraction rejection and rejects non-project absolute paths before lazy snapshot construction.
- **Dependency semantics remain available** — eager/lazy referenced-source overlays update consumer diagnostics without returning render documents from the declaring source; discovery dependency evidence remains in `tests/registry-integration.test.ts`.
- **Imported non-root project source** — `tests/template-analysis-integration.test.ts` configures one entry file and verifies local and sibling imports through the program before lazy scope expansion; excluded, nonexistent, dependency, and unrelated files are rejected without a successful empty analysis.
- **Consistent full-project admission** — two-root lazy integration checks synchronous filtering, asynchronous validation, and extraction before and after scope expansion and import removal; the first analysis reuses its validated snapshot, and a rejected initial request publishes no scope.
- **Program-complete source admission** — cold lazy integration covers import and triple-slash-reference links, reports uninitialized synchronous membership explicitly, returns the same initialized answer across all three operations, and revalidates removal; cold validation and extraction share one initial program.
- **Cold lazy overlay invalidation** — `tests/template-analysis-integration.test.ts` covers standalone/consumer overlay edits and removal plus import addition/removal after cold validation. `packages/cem-analyzer-ts7/test/template-session.test.ts` deterministically updates an overlay during validation, rejects stale source-file publication, extracts the edited text, and counts exactly one disposal per initial snapshot.
- **Concurrent cold lazy scope ownership** — `packages/cem-analyzer-ts7/test/cold-lazy-concurrency.test.ts` races two cold extractions, covers normal/cancelled/invalidated scope construction with and without an import and an active validation reader, checks an update immediately after ownership transfer, and verifies subsequent reads, updates, and one disposal per initial snapshot. `tests/template-analysis-integration.test.ts` repeats the concurrent extraction/read/update scenario through the public registry.
- **Cancelled cold lazy mutation** — the same engine suite aborts cold update and overlay removal in flight, compares `containsOverlays` and extracted text with the prior content, and proves cancelled validation leaves synchronous membership unknown rather than publishing its source-file set.
- **Pending overlay before initial template extraction** — `packages/cem-analyzer-ts7/test/cold-lazy-concurrency.test.ts` overlaps addition and removal with extraction. `tests/template-analysis-integration.test.ts` checks the resulting Lit import and diagnostics through the registry.
- **Scope loses its only import** — `tests/template-analysis-integration.test.ts` removes, restores, and replaces the importing overlay and checks membership and template analysis after each transition.
- **Explicit discovery root remains excluded from template analysis** — `tests/template-analysis-integration.test.ts` rejects extraction and analysis before and after lazy initialization and after overlay changes. It verifies that the public member type remains available and a rejected cold request publishes no scope.

### Discovery compatibility

- **Explicit standalone dependency entrypoint** — `tests/template-analysis-integration.test.ts` compares eager and lazy collection of the same explicitly configured package, exercises scope extension, and verifies that an unrelated installed package remains excluded.
- **Ordered lazy scope and overlay changes** — `packages/cem-analyzer-ts7/test/cold-lazy-concurrency.test.ts` covers pending edits before initial scope and validation, queued removal in cold and initialized sessions, invalidated builders, and both orders of active scope expansion and import removal. The multi-root case removes a virtual overlay, checks the restored text, and keeps an import shared with another root while dropping the unreachable file.
- **Logical operation cancellation** — the same suite checks prior text and membership after cancellation, including overlay removal. The cold cancellation case waits for initial program invalidation before aborting the mutation.

### Registry compatibility

- **Registry operation cancellation** — `packages/analyzer-core/test/session.test.ts` aborts after index preparation or cold invalidation and separately after discovery returns but before registry publication. It checks scope creation, cold and active overlay addition and removal, the abort reason, current and subsequent views, generation, snapshot and overlay provenance. Separate cases check read-only collection and semantic queries.

### Canonical Lit template identity

- **Renamed direct import** — `tagged-template-probe.test.ts` and `template-session.test.ts` resolve direct and renamed imports to `lit-html` declarations.
- **Namespace and re-export access** — both probes cover namespace access and a multi-module renamed re-export chain.
- **Unrelated local html function** — `template-session.test.ts` retains the local declaration rather than canonical Lit identity; facade classification rejects it because it is not the canonical Lit declaration.
- **Static tag without static substitutions** — `template-session.test.ts` distinguishes static declarations and proves ordinary values are not `StaticValue`; facade analysis accepts such bindings without expanding values.
- **Static value may affect markup** — `lit-document.test.ts` checks uncertainty records and `template-analysis-integration.test.ts` verifies `literal` produces `static-value-uncertainty` without a binding diagnostic. `template-session.test.ts` also proves canonical aliases, constrained and unconstrained type parameters, symbol-less conditional types, heritage, and intersections through real TS7 types, all dispatched through `getTemplateBindingSemantics('lit')`.
- **Static value changes dependent markup** — eager/lazy integration cases place `unsafeStatic` comment and `textarea` prefixes before an invalid property; both return unknown binding shapes and static-uncertainty issues without a property diagnostic. Nested-template parser tests preserve independent documents.

### Virtual HTML and expression identity

- **Multiple interpolations** — `lit-document.test.ts` checks deterministic collision-resistant markers and multiple exact property/expression associations.
- **Case-sensitive property binding** — the same suite proves `.itemCount` retains casing and its exact original range.
- **Nested Lit template** — `tagged-templates.test.ts` extracts independent outer/nested records; `lit-document.test.ts` keeps the outer expression and nested document independent.

### Bidirectional UTF-16 source mapping

- **Escapes and CRLF** — `source-map.test.ts` covers ordinary runs, escape families, CR/CRLF normalization, enclosing mappings, and reverse lookups.
- **Unicode source ranges** — the same suite verifies exact offsets around non-BMP Unicode and two escaped UTF-16 surrogates in UTF-16 code units.
- **Escaped property name** — `lit-document.test.ts` verifies that `.\u0063ount` retains decoded `count`, an enclosing raw range, and expression-only semantics; integration emits the diagnostic over the raw escape instead of dropping it.
- **Position inside an interpolation** — interpolation mapping tests assert both `${...}` and nested expression ranges in forward and reverse lookups.

### Tolerant expression-only binding extraction

- **Expression-only property binding** — `lit-document.test.ts` identifies the element, property, exact name range, and expression range; the legacy counter integration confirms the resulting range. Quoted and unquoted single-expression modifiers have dedicated parser and integration regressions matching Lit's expression-only behavior.
- **Boolean and event bindings** — the same suite checks `?active` and `@change` ranges excluding modifiers.
- **Incomplete markup** — an unfinished start-tag case produces parse issues and retains a reliable property through the mapping-backed fallback without throwing.
- **Mixed or unsupported value** — parser tests retain mixed/attribute/child structures; integration analysis reports unsupported issues without incompatible-type or callability diagnostics.
- **Unquoted expression before self-closing tag end** — parser and integration cases verify `@input=${value}/>` receives a mapped virtual separator, remains expression-only, and preserves the original expression range and event diagnostic.
- **Nearest child owner** — `lit-document.test.ts` verifies nested `span` ownership and parent `p` ownership after closed `span` and void `br` siblings.
- **HTML lexical context** — parser tests cover quoted `>`, complete comment/doctype delimiters, RCDATA/RAWTEXT, text `<`, and unfinished tags; eager/lazy integration verifies completion for comment arrows, doctype, textarea/style, uppercase tags, and same-tag duplicate attributes, plus self-closing diagnostics. The follow-up prefix benchmark in `docs/performance.md` records near-linear recovery without a timing gate.
- **RCDATA and RAWTEXT closing tags** — eager/lazy integration covers all four tags, mixed casing and whitespace, expressions, false closing suffixes, and positions inside/outside text mode; completion and property/event diagnostics resume only after exact closing tags.
- **Interrupted raw-text closing candidate** — parser and eager/lazy integration cases interrupt empty, partial, and fully matched closing names with another real closing tag, cover `/` and non-HTML whitespace after a matched name, and distinguish slash-started unquoted values inside and after raw-text elements. The independent fifth-review matrix recovers all 20 completion and 40 diagnostic cases per mode.

### Local checker-backed binding diagnostics

- **Incompatible property expression** — the legacy counter integration reports `no-incompatible-type-binding` with exact `count` range and real source/target type text.
- **Compatible property expression** — the same fixture's numeric binding produces no diagnostic.
- **Asymmetric accessor write type** — eager/lazy integration accepts a string into `number | string` setter input despite a `number` getter, rejects it for a `number` setter despite a wider getter, and keeps hover read-type text unchanged.
- **Generic or readonly write target is unavailable** — eager/lazy integration covers two heirs with different type arguments, positive and negative source values, getter-only, and `readonly`; generic/readonly writes report `binding-type-unavailable`, while a non-generic asymmetric setter and hover remain valid.
- **Unsupported Lit runtime value** — eager/lazy integration covers `live`, `guard`, `noChange`, `nothing`, a `DirectiveResult | number` union, and generic `DirectiveResult`/`typeof nothing` constraints; all produce `unsupported-lit-binding-value` without fabricated diagnostics.
- **Erroneous event member type** — integration distinguishes erroneous and `unknown` `handleEvent` types from explicit `any`; erroneous/unknown members produce `binding-type-unavailable`, while explicit `any` remains accepted.
- **Shared constraints are not cycles** — eager/lazy integration covers shared union/intersection constraints, a genuine recursive constraint, and a directive branch; ordinary shared branches produce checker diagnostics, recursion is incomplete, and the directive is unsupported.
- **Unsaved member type change** — cache and referenced-project integration cases show successor acceptance and immutable prior diagnostics.
- **Boolean binding policy** — `binding-types.test.ts` covers source/target incompatibility, nullable boolean, constrained and unconstrained source/target parameters, boolean intersections, explicit `any`, and incomplete types; integration checks exact `active`/`count` diagnostics. The legacy-versus-runtime distinction is documented in `docs/parity.md` and the research note. The same suite verifies that `vanilla` has no template-binding strategy rather than falling back to Lit semantics.
- **Callable event listener** — `binding-types.test.ts` accepts functions, callable `handleEvent`, nullish removal, and explicit `any`; integration accepts function/object/nullish listeners.
- **Non-callable event listener** — engine tests reject numbers and non-callable `handleEvent`; integration reports exact `no-noncallable-event-binding` on `bad`. The compound-expression regression verifies root-range typing for calls and property access rather than leftmost-leaf typing.

### Explicit template-analysis incompleteness

- **Unknown component** — integration returns `unknown-template-component` and no fabricated binding diagnostic.
- **Unavailable expression type** — an unresolved expression returns `binding-type-unavailable` through real checker error filtering, with no substituted `any` or display-text type.
- **Explicit any** — property integration accepts an explicitly annotated `any` target; engine boolean/event tests preserve explicit `any` compatibility.
- **Unavailable eager member type** — eager/lazy integration binds a `MissingType` member beside valid members; only that binding reports `binding-type-unavailable`, valid checks remain intact, and hover returns no erroneous type.

### Host-neutral property feature DTOs

- **Property completion** — integration completion returns the unused `other` property with current type while filtering existing `count` and `label` bindings; unfinished tags are covered by the completion-isolation regression.
- **Completion position and element isolation** — lazy integration covers repeated tags in one template and across templates, an unfinished tag, and an ordinary attribute value; another element's `count` no longer hides the candidate and the ordinary attribute returns no completion.
- **Completion excluded by static uncertainty** — eager/lazy integration suppresses completion in a document containing `unsafeStatic`, while an ordinary static template and independently extracted documents retain their candidates.
- **Feature on a diagnostic-ineligible property** — lazy mixed-binding integration returns hover and definition after enrichment while preserving `unsupported-mixed-binding` and no type diagnostic.
- **Property hover** — hover returns current type, documentation, and exact origin range for local and inherited members.
- **Property definition** — definitions link exact origin ranges to local and inherited canonical declaration files.
- **Unknown property feature target** — hover/definition requests outside a resolvable member and inside static-value-unknown markup return `undefined`; ordinary mixed-binding features remain available.
- **Host delivery remains separate** — public DTO tests contain only serializable data; `analyzer-core` declares no VS Code/LSP dependency or provider registration. Mapping and parsing utilities are imported through the public package entry point in tests and the probe, with virtual-versus-source coordinates documented in the core guide. Binding policies are dispatched through `getTemplateBindingSemantics`, not Lit-specific collector/session methods. The probe's normal control returns diagnostics without timing/host transport calls.

### Snapshot-scoped template operations

- **Cancelled analysis** — integration pre-cancellation preserves the prior current result; existing engine/core cancellation suites cover in-flight logical cancellation and mutation boundaries. A dedicated extraction-window update regression rejects supersession instead of publishing mixed snapshots.
- **Cross-snapshot semantic input** — `packages/cem-analyzer-ts7/test/session.test.ts` rejects foreign, stale, and forged references; `packages/analyzer-core/test/session.test.ts` verifies forwarding validation.
- **Expression handle cannot follow a member successor** — eager/lazy integration creates an expression and member sharing `number`, updates the consumer, and rejects the old expression for type text/event policy while the member successor remains readable.
- **Repeated expression queries retain bounded references** — `packages/cem-analyzer-ts7/test/semantics.test.ts` verifies repeated exact-range queries return the same expression reference with a distinct member reference; the review retention probe remains constant at 83 eager and 1 lazy stored type after 200 analyses.
- **Superseded or cancelled feature result** — integration pre-aborts cached completion/hover/definition and deterministically replaces the document during lazy enrichment; every operation rejects instead of returning stale or empty DTOs.
- **Compatible template reuse** — integration proves identical document reuse after a member-type overlay, rebuild after source-range shifting, current-snapshot semantic recomputation, immutable prior results, and last-use history retention with `retentionBound: 0` across successive snapshots. Feature queries reuse the current analysis without re-extraction.

### Lazy and referenced-project analysis

- **Lazy property query** — union/`any` integration enriches `counter-element` while indexed `other-element` remains `not-collected`.
- **Referenced component property** — eager/lazy integration resolves `lib/dist` to `lib/src` without generated declarations and applies an unsaved referenced-source type update.
- **Dependency render implementation** — the referenced component's own render template is present but every returned document and diagnostic remains scoped to the consumer file.

## Measurement evidence

`probes/template-analysis.mjs` separates extraction request metrics from zero-request virtual-document/parse5 work, checks one real diagnostic in normal and instrumented modes, and asserts zero normal-mode timing retrievals. Its warm section records seven requests for repeated analysis and zero requests for hover after analysis. `packages/cem-analyzer-ts7/test/template-session.test.ts` pins three requests for 200 warm extractions sharing one direct `lit-html` symbol. Independent review benchmarks were rerun for parser scaling, tag resolution, exact-range indexing, lexical-prefix recovery, repeated-handle retention, first-lazy snapshot reuse, duplicate readonly lookup, closing-tag matching, and cold admission; before/after records and their non-gating limitations are in `docs/performance.md`. TS7-specific API observations and limitations are recorded separately in [Template-analysis API evidence](../../../docs/research/2026-12-11-template-analysis-api.md).
