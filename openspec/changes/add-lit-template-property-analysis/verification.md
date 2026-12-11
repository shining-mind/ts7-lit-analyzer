# Verification

## Commands

- `pnpm build`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test`
- `openspec validate add-lit-template-property-analysis --strict`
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

### Canonical Lit template identity

- **Renamed direct import** — `tagged-template-probe.test.ts` and `template-session.test.ts` resolve direct and renamed imports to `lit-html` declarations.
- **Namespace and re-export access** — both probes cover namespace access and a multi-module renamed re-export chain.
- **Unrelated local html function** — `template-session.test.ts` retains the local declaration rather than canonical Lit identity; facade classification rejects it because it is not the canonical Lit declaration.
- **Static tag without static substitutions** — `template-session.test.ts` distinguishes static declarations and proves ordinary values are not `StaticValue`; facade analysis accepts such bindings without expanding values.
- **Static value may affect markup** — `lit-document.test.ts` checks uncertainty records and `template-analysis-integration.test.ts` verifies `literal` produces `static-value-uncertainty` without a binding diagnostic. `template-session.test.ts` also proves canonical aliases, constrained and unconstrained type parameters, symbol-less conditional types, heritage, and intersections through real TS7 types, all dispatched through `getTemplateBindingSemantics('lit')`.

### Virtual HTML and expression identity

- **Multiple interpolations** — `lit-document.test.ts` checks deterministic collision-resistant markers and multiple exact property/expression associations.
- **Case-sensitive property binding** — the same suite proves `.itemCount` retains casing and its exact original range.
- **Nested Lit template** — `tagged-templates.test.ts` extracts independent outer/nested records; `lit-document.test.ts` keeps the outer expression and nested document independent.

### Bidirectional UTF-16 source mapping

- **Escapes and CRLF** — `source-map.test.ts` covers ordinary runs, escape families, CR/CRLF normalization, enclosing mappings, and reverse lookups.
- **Unicode source ranges** — the same suite verifies exact offsets around non-BMP Unicode in UTF-16 code units.
- **Position inside an interpolation** — interpolation mapping tests assert both `${...}` and nested expression ranges in forward and reverse lookups.

### Tolerant expression-only binding extraction

- **Expression-only property binding** — `lit-document.test.ts` identifies the element, property, exact name range, and expression range; the legacy counter integration confirms the resulting range. Quoted and unquoted single-expression modifiers have dedicated parser and integration regressions matching Lit's expression-only behavior.
- **Boolean and event bindings** — the same suite checks `?active` and `@change` ranges excluding modifiers.
- **Incomplete markup** — an unfinished start-tag case produces parse issues and retains a reliable property through the mapping-backed fallback without throwing.
- **Mixed or unsupported value** — parser tests retain mixed/attribute/child structures; integration analysis reports unsupported issues without incompatible-type or callability diagnostics.

### Local checker-backed binding diagnostics

- **Incompatible property expression** — the legacy counter integration reports `no-incompatible-type-binding` with exact `count` range and real source/target type text.
- **Compatible property expression** — the same fixture's numeric binding produces no diagnostic.
- **Unsaved member type change** — cache and referenced-project integration cases show successor acceptance and immutable prior diagnostics.
- **Boolean binding policy** — `binding-types.test.ts` covers source/target incompatibility, nullable boolean, constrained and unconstrained source/target parameters, boolean intersections, explicit `any`, and incomplete types; integration checks exact `active`/`count` diagnostics. The legacy-versus-runtime distinction is documented in `docs/parity.md` and the research note. The same suite verifies that `vanilla` has no template-binding strategy rather than falling back to Lit semantics.
- **Callable event listener** — `binding-types.test.ts` accepts functions, callable `handleEvent`, nullish removal, and explicit `any`; integration accepts function/object/nullish listeners.
- **Non-callable event listener** — engine tests reject numbers and non-callable `handleEvent`; integration reports exact `no-noncallable-event-binding` on `bad`. The compound-expression regression verifies root-range typing for calls and property access rather than leftmost-leaf typing.

### Explicit template-analysis incompleteness

- **Unknown component** — integration returns `unknown-template-component` and no fabricated binding diagnostic.
- **Unavailable expression type** — an unresolved expression returns `binding-type-unavailable` through real checker error filtering, with no substituted `any` or display-text type.
- **Explicit any** — property integration accepts an explicitly annotated `any` target; engine boolean/event tests preserve explicit `any` compatibility.

### Host-neutral property feature DTOs

- **Property completion** — integration completion returns the unused `other` property with current type while filtering existing `count` and `label` bindings.
- **Property hover** — hover returns current type, documentation, and exact origin range for local and inherited members.
- **Property definition** — definitions link exact origin ranges to local and inherited canonical declaration files.
- **Unknown property feature target** — hover/definition requests outside a resolvable member return `undefined`.
- **Host delivery remains separate** — public DTO tests contain only serializable data; `analyzer-core` declares no VS Code/LSP dependency or provider registration. Mapping and parsing utilities are imported through the public package entry point in tests and the probe, with virtual-versus-source coordinates documented in the core guide. Binding policies are dispatched through `getTemplateBindingSemantics`, not Lit-specific collector/session methods. The probe's normal control returns diagnostics without timing/host transport calls.

### Snapshot-scoped template operations

- **Cancelled analysis** — integration pre-cancellation preserves the prior current result; existing engine/core cancellation suites cover in-flight logical cancellation and mutation boundaries. A dedicated extraction-window update regression rejects supersession instead of publishing mixed snapshots.
- **Cross-snapshot semantic input** — `packages/cem-analyzer-ts7/test/session.test.ts` rejects foreign, stale, and forged references; `packages/analyzer-core/test/session.test.ts` verifies forwarding validation.
- **Compatible template reuse** — integration proves identical document reuse after a member-type overlay, rebuild after source-range shifting, current-snapshot semantic recomputation, immutable prior results, and last-use history retention with `retentionBound: 0` across successive snapshots. Feature queries reuse the current analysis without re-extraction.

### Lazy and referenced-project analysis

- **Lazy property query** — union/`any` integration enriches `counter-element` while indexed `other-element` remains `not-collected`.
- **Referenced component property** — eager/lazy integration resolves `lib/dist` to `lib/src` without generated declarations and applies an unsaved referenced-source type update.
- **Dependency render implementation** — the referenced component's own render template is present but every returned document and diagnostic remains scoped to the consumer file.

## Measurement evidence

`probes/template-analysis.mjs` separates extraction request metrics from zero-request virtual-document/parse5 work, checks one real diagnostic in normal and instrumented modes, and asserts zero normal-mode timing retrievals. Its warm section records eight requests for repeated analysis and zero requests for hover after analysis. The dated small-fixture record is in `docs/performance.md`; it establishes no representative-project budget. TS7-specific API observations and limitations are recorded separately in [Template-analysis API evidence](../../../docs/research/2026-12-11-template-analysis-api.md).
