# Design

## Context

See `proposal.md` for motivation and `specs/` for the behavioral contract.

`Targets` is already shared by rule visitors, but it maintains native HTML name, conversion and reflection tables separately from the generated data used by completion and hover. Component alias lookup is repeated in `Targets`, `markup-features.ts` and `markup-definition.ts`. Event names are reduced to `isUnknownEvent(): boolean`, and `analysis.ts` conditionally installs `rejectsDocumentedEvent` only when `no-unknown-event` is active.

All these paths receive one `SemanticInput` tied to the current registry view and `BindingContext`. That is the required lifetime boundary: resolved types and native symbols may be cached only on a `Targets` instance belonging to that input. Public completion, hover, definition and diagnostic DTOs must remain serializable and compatible.

## Goals / Non-Goals

**Goals:**

- Make `Targets` the on-demand semantic entry point for native attributes, effective component aliases and event evidence.
- Reuse one indexed HTML vocabulary for rules and markup features without importing VS Code APIs or changing discovery contracts.
- Return enough target identity for each caller to make its own conversion, hover, navigation and completion decisions.
- Preserve getter read types, setter write types, coverage reporting and snapshot/generation validation.
- Deliver the shared HTML lookup in a form that lets #112 change native acceptance without another editor lookup migration.

**Non-Goals:**

- Expanding accepted native attributes or fixing the `datetime`, `srcset` and `datetim` outcomes owned by #112.
- Changing hover's getter-based presentation (#100), generic receiver instantiation (#107), or presence-binding policy (#108).
- Moving registry operations out of core, adding a public semantic-handle API, or exposing checker objects in host-facing results.
- Executing converters, directives or event metadata to obtain answers.

## Decisions

### 1. Index the generated HTML data behind the semantic vocabulary

Extend `template/semantics/html-data.ts` with neutral HTML attribute/event evidence and a lazily created, immutable built-in index over the existing generated `template/html-data.ts`. Keep the generated file and its generator unchanged. The index will provide tag lookup, global/tag-local attribute merging, `on*` event documentation and the existing keyword, Boolean, numeric and reflection facts currently held in `targets.ts`.

An attribute evidence record will distinguish:

- effective attribute spelling and optional documentation;
- optional reflected DOM property name;
- Boolean-presence metadata, text keywords and case behavior;
- inbound conversion and any session-local value constraints.

`Targets` will compose this built-in evidence with the session's immutable `HtmlVocabulary`. Existing precedence remains: explicit component mappings first, stronger platform/component value semantics before custom data, SVG data only in the SVG namespace, and no property-to-attribute inference. Dynamic `data-*` and supported ARIA handling stay in target resolution. Legacy conversion and reflected-property evidence are derived independently of optional generated descriptions. Attribute-list caching is limited to finite built-in tag scopes; all unknown tags share one frozen global list. Session-only tags supplement built-in completion without erasing native descriptions, and component presentation retains its existing priority.

For this change, native _recognition_ retains the existing acceptance gate so #112 owns the behavior correction. The shared vocabulary already supplies the metadata and reflection model needed by that fix; #112 can replace the gate without changing completion, hover or definition call sites. This is preferable to fixing #112 implicitly during an architectural migration or maintaining two new parallel metadata indexes.

### 2. Make `AttributeTarget` carry identity as well as conversion

Keep the existing `known | missing | unavailable` outcome and conversion/write `type`, but add the effective component attribute resolution and backing field name when present. `Targets.attribute()` remains the cached, namespace-specific lookup and becomes the only semantic alias-resolution path.

Update callers as follows:

- rules continue to decide diagnostics from `kind`, conversion and write type;
- value and toggle completion consume the returned target instead of repeating `resolveAttribute`;
- hover uses the returned field and attribute metadata, then requests the member's read type separately;
- definition uses the shared attribute identity to select `memberDeclaration` without resolving conversion or write types, with the existing verified documentation fallback only when that effective target permits it.

Property reads for hover remain intentional reads through `registry.memberType`. The `type` carried by an attribute target remains the available write type used for conversion and literal eligibility. A string sentinel from property resolution remains unavailable evidence and never becomes a getter fallback.

An alternative was a second public binding-facts service alongside `Targets`. It was rejected because it would duplicate receiver caching and make snapshot ownership less clear. Another was to return only a field name from a small alias helper; that would still separate alias identity from conversion and write availability.

### 3. Replace the event Boolean with a cached tri-state target

Add `Targets.event(tag, name)` with `known | missing | unavailable` evidence and applicable component/native facts. Resolution is positive-first:

1. confirmed component declarations/dispatches establish a known event and retain component presentation;
2. a symbol in the applicable DOM event map establishes a known native event independently of payload validity, with any valid payload type and documentation retained for presentation;
3. session-local HTML event evidence establishes a known fallback while preserving more specific component or platform evidence;
4. only when no applicable positive source matches, incomplete component event coverage, an unavailable receiver or a missing required event map produces unavailable evidence;
5. only complete component documentation plus available applicable platform evidence with no matching name produces `missing`.

A native `click` and a confirmed component event therefore remain `known` even when another part of the component's event documentation is incomplete; only an unmatched name on that component becomes `unavailable`.

Cache results by namespace, tag, exact event spelling and presentation requirement on the current `Targets`. Name-only checks return explicit custom positives before instance or event-map lookup. Native payload type and documentation are loaded only for hover, so an unknown-name check does not pay for presentation.

`no-unknown-event` reports only `missing`. For `unavailable`, its active visitor records the existing `binding-type-unavailable` coverage code at the event name and emits no unknown-event finding. With the rule `off`, no visitor or name-check coverage is requested. With `warn` or `error`, unavailable evidence produces coverage without a name diagnostic; HTML suppression never removes that coverage. Listener callability remains independent in every configuration. Reusing the existing issue code avoids a new public code for the same unavailable semantic target category.

Completion and hover consume the shared event result for verified component/native facts. Definition uses it to establish the current event before selecting the existing nearest JSDoc or dispatch targets. Presentation-only manifest documentation retains its existing independent eligibility and freshness guards.

### 4. Remove rule policy from markup documentation queries

Delete `rejectsDocumentedEvent` from `SemanticInput` and the active-rule branch in `withDocumentation`. Manifest records and their currentness guard are supplied independently of `no-unknown-event`. A documented event therefore has the same completion and hover eligibility with the rule on or off, while diagnostics still use the resolved event evidence. For a CEM-only name, eligible documentation and an enabled unknown-event diagnostic may coexist; disabling the rule removes only the diagnostic.

Pass `htmlData: this.htmlData` in the ordinary markup query input and the prepared-name query input, with or without manifest documentation. This preserves the session's vocabulary after the callback is removed and lets completion and hover use the same custom evidence as diagnostics. Separate sessions sharing one registry retain their own immutable vocabularies.

This replaces policy-based feature filtering with fact-based feature eligibility. Reusing `isUnknownEvent` as a presentation filter was the source of the coupling and cannot represent unavailable evidence safely.

### 5. Preserve operation lifetimes and bounded work

The new attribute and event maps live on `Targets`, alongside the existing receiver and write caches. Rules share one instance per run; each markup operation creates its namespace-specific instance on the captured input. No resolved native object enters current-analysis retention or crosses a registry generation.

The built-in HTML index contains only immutable strings, sets and plain data, so it may be shared across sessions. Session-local input is still copied per session. Registry enrichment remains driven by the existing analysis/feature requirements; removing the rule callback must not trigger event enrichment merely to display provisional documentation.

Run focused baseline tests before editing, then compare eager/lazy results and fresh versus incremental answers. Use paired performance measurements for template analysis, edits and metadata providers, plus affected CLI and editor scenarios. Inspect checker calls and query counters for added per-attribute lookups.

## Risks / Trade-offs

- [Using shared native metadata accidentally fixes #112 or accepts arbitrary DOM properties] → Keep the existing native recognition gate in this change, add baseline controls for `datetime`, `srcset`, `datetim`, wrong-element names, SVG and custom data, and leave the behavior-changing assertions to #112.
- [A richer attribute target tempts hover to display its write type] → Keep read-type lookup explicit and add asymmetric accessor assertions for setter-based writes, getter-based hover and common definition targets.
- [Tri-state events introduce new warnings or coverage noise] → Test known, proven-absent and incompletely documented events in both profiles, with `no-unknown-event` on and off, and assert exact issue codes and ranges.
- [Removing the documentation rejection callback revives stale manifest names] → Retain `documentation.current()` and `isMarkupDocumentationCurrent` checks and repeat the existing manifest-race tests with both rule levels.
- [Per-name semantic resolution increases editor latency] → Cache by current target identity, defer write/type work until requested and compare warm provider latency and work counters with the baseline.
- [Alias fallback restores displaced documentation targets] → Test inherited renames, disabled mappings and independent documented attributes through hover and definition before changing the fallback code.

## Migration Plan

1. Record the starting SHA, run focused baseline regressions and capture the applicable performance baseline.
2. Land the shared HTML vocabulary and migrate target/feature consumers with native acceptance unchanged; this is the handoff point that unblocks #112.
3. Migrate component aliases and write-target consumers, then replace event Boolean resolution and remove the policy callback.
4. Run focused and cross-host regressions, real Extension Development Host and installed-VSIX checks, and paired performance comparisons.
5. Update the BD-7 design history only after the replacement is verified. Rollback is a normal revert of the uncommitted or reverted core change; no data migration, dependency change or public DTO migration is required.
