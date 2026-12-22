# Design

## Context

[Issue #5](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/5) builds on the documents from #3 and the effective configuration records from #4. At `a98eccc`, #4 is merged but its discovery and registry deltas still live under `complete-lit-registry-metadata`. Consume those contracts as delivered. Archiving #4 independently must leave this change applicable.

In `packages/analyzer-core/src/template/analysis.ts` the session currently selects three expression-only checks, reports other parts through `addUnsupportedBindingIssues` and looks up a same-named property when boolean attribute resolution fails. `lit-binding.ts` classifies whole unions containing directives and sentinels as unsupported. `AnalyzerDiagnostic` has only `error`. The CLI counts every finding as an error and VS Code hardcodes Error.

The [rule matrix](../../../docs/parity.md) and [legacy fixtures](../../../tests/fixtures/legacy/src/test/rules/) distinguish the implemented rules from the declared catalog. In particular, legacy reports bad toggle targets through a general type rule and skips all three dedicated tests. The pinned Lit runtime in the fixture lockfile provides the reference for part commits and directive placement.

## Goals / Non-Goals

**Goals**

Make a rule result explainable from a reliable source location, the active rule policy and evidence belonging to a single captured TS7 snapshot. Keep the work independently verifiable in stages. Preserve current feature availability under missing imports, disabled checks and partial metadata.

**Non-Goals**

No CEM generation from templates, client-facing checker API, additional TypeScript program, manifest requirement, project graph optimization or execution of code from the analyzed project. No new CLI options, VS Code settings, code actions, security-system preset, CSS validation, event payload inference or general expression evaluator. Settings readers and legacy option aliases remain host work.

## Decisions

### Keep orchestration and rule semantics separate

Use the existing session as the operation owner. Capture admission, cancellation, final program, enrichment, generation and publication there. Prepare a per-file rule context in `analyzer-core` with the requested source, immutable documents, refreshed registry view, operation-local `BindingContext` and normalized policy. Keep it private. Do not accumulate independent rule visitors or mutable semantic caches on the session itself.

| Responsibility           | Owner              | Evidence and output                                                                         |
| ------------------------ | ------------------ | ------------------------------------------------------------------------------------------- |
| Public component API     | `cem-analyzer-ts7` | Existing registration, declaration, configuration, member references and coverage           |
| Lookup and enrichment    | Core registry      | Existing component records and snapshot-scoped view, including conflicts and exact mappings |
| Target resolution        | Core analysis      | Effective component or platform member, documented names, read and write evidence           |
| Part semantics           | Core analysis      | Placement, conversion, assignability, removal, skipped write or incomplete evidence         |
| Rule policy and findings | Core analysis      | Source-local declaration, structure, value and import checks, diagnostic spans and levels   |
| Transport                | CLI and editor     | Presentation of core diagnostics and separate coverage issues                               |

Adding compatibility methods to discovery or registry would couple project indexing to template use. Read native evidence only during the leased operation. Use existing component identities and source ranges to find local declarations. Invalid registrations and non-public declarations can be absent from the public record. Inspect the requested source's own TS7 nodes for those rules, including when there are no template records. Never add private members to the public API to support a lint rule. Resolve imported symbols by canonical provenance and reuse the configured program's registration and class evidence. Skip declaration checks in closed, unselected, dependency and declaration-only sources.

### Separate built-in definitions from rule execution

Keep the 23 legacy IDs exhaustive for parity reporting and typed built-in options. Define each rule by its stable ID, profile levels and applicable checks. Build the session's rule set from these definitions. Validate IDs against that set and reject duplicate definitions. Keep the CSS reservation separate from executable checks until #9. Dispatch, suppression, ordering and publication operate on rule definitions and findings without enumerating built-in IDs.

Each check receives the same operation-scoped context and reports a finding through a collector bound to its definition. The core assigns the ID and severity, maps the location and applies suppression and deduplication. The session owns the snapshot lease and waits for pending checks to settle. It rejects cancelled or superseded results, including a changed registry generation. A rule cannot publish directly to a host or reuse a native handle across operations.

Future user rules are trusted analyzer code. Adding a definition later should require no second execution path or changes to the common policy and reporting machinery. For #5, exercise that boundary with an internal test definition only. Do not ship public registration, a plugin loader or a sandbox. The analyzer continues to treat application directives, converters and other project code as data.

### Resolve the rule policy once

Extend `TemplateAnalysisOptions` with an optional boolean `strict` and a typed partial map `rules`. Keep session policy separate from document parsing options. At session creation, copy and validate the options, select the legacy default profile unless `strict: true`, then apply explicit overrides. Resolve each level as `rules[id] ?? profile[id]` before filtering out disabled checks. This lets `warn` or `error` enable a rule whose profile level is `off`. Map `warn` to diagnostic severity `warning`. Keep the resolved policy immutable and local to the session. Reject unregistered IDs and invalid levels. CLI and VS Code configuration readers remain separate work. A disabled check never changes target visibility. Avoid import traversal when its rule is off. Keep incompleteness from attempted checks and extraction separate from diagnostic filtering.

Build suppression intervals from static HTML comment nodes with a standalone `@ts-ignore` token, using the next explicit sibling element and its HTML descendants in the same document. Do not delete the parsed subtree. This preserves property features, source maps and independent nested templates. Use only reliable ranges and tree ownership. An unprovable boundary cannot suppress a later sibling. Do not treat TypeScript comments as a second suppression language.

Collect findings before publication. Select a primary cause before applying rule levels. For one invalid value, structural errors precede invalid placement, then specialized attribute checks (nullable, boolean, complex), then generic type checks. A toggle with a proven invalid target belongs only to `no-invalid-boolean-binding`. A good target with a bad source belongs to `no-incompatible-type-binding`. Disabling one never renames the finding. Independently actionable name, value and import findings can coexist. Deduplicate identical rule and location pairs, order by original UTF-16 start, end and ID, then freeze the result. Issue codes do not acquire a diagnostic severity.

### Resolve names without inventing property types

Use the captured checker's global `HTMLElementTagNameMap` declaration and the applicable instance member for a native tag. Check global rather than lexically shadowed declarations. For a registered component consult the registry first. Use the actual instance's proven DOM heritage for a missing inherited platform member, including augmentations. Never fall through a conflict, private or readonly override, incomplete nearer declaration, or missing instance substitution. Do not use a blanket HTMLElement fallback for unknown tags. Preserve setter write versus getter read targets. An unavailable write remains incomplete.

The pinned async API declares `resolveName`, `getDeclaredTypeOfSymbol`, `getPropertyOfType`, `getTypeOfPropertyOfType`, `isReadonlySymbol` and intrinsic type getters. Prove these paths on configured and server-owned snapshots before relying on them. Check for error types before testing explicit `any`. Keep native types inside the lease, including types for platform declarations. An independent DOM program or JSON type strings would silently ignore the project's libraries and augmentations.

HTML attribute meanings need a bounded vocabulary alongside the checker. Keep a documented, tested core mapping of native/global attribute spellings, reflection names, boolean presence and enumerated values. Include `maxlength` → `maxLength`, `readonly` → `readOnly`, `disabled`, `value`, `type`, `title`, `class`, `style`, `slot`, `data-*` and ARIA examples. Cover the native cases in the legacy fixtures and document any gaps. Use DOM event maps for native event names. Spelling data cannot supply a TS type. Unknown names require sufficiently complete evidence for the relevant surface. Do not interpret undocumented custom events or slots as an empty closed set. For a documented slot list, compare literal assignments on direct children with the receiving component, including the default slot. Distinguish an unknown component from unavailable platform evidence.

Use exact effective component mappings before independently established global attributes. Never revive `attribute: false`, state, a removed alias or an unresolved override via same-name property lookup. Preserve `.readOnly` independently of `?readonly`. A documented attribute without conversion or usable type evidence can establish a known name alone.

### Check the value committed by each part

Follow `lit-html/development/lit-html.js` and `@lit/reactive-element/development/reactive-element.js` in the pinned fixture. Keep a small set of part outcomes (ordinary checker value, no write, removal, incomplete) with the source branch that produced each. Use TS7 for all JS assignability. Inspect only the facts needed for Lit conversions, presence, literal membership, legal placement and callability.

- **Properties.** Preserve ordinary source expressions as complete checker types. Sentinels require special handling. Map `nothing` to `checker.getUndefinedType()` and let `isTypeAssignableTo` honor the project's nullability. A sole `noChange` performs no assignment. Keep mixed property, event and boolean inputs without a reliable single expression incomplete, with structural checks where supported.
- **Boolean toggles.** Retain the accepted nullable boolean source policy in both profiles despite Lit truthiness. Keep the existing boolean-compatible target branch rule for known boolean members, including aliases. A known non-boolean member fails even if the value is truthy. Identify native boolean attributes by HTML semantics. Unknown converter behavior stays incomplete. A sentinel removal is not a string or a new ordinary property write.
- **Ordinary attributes.** Distinguish static presence, literal text, one expression and mixed strings. Lit commits nullish values as empty text, which motivates the nullable attribute rule at its configured level. `nothing` removes the entire attribute even in a mixed value. `noChange` can retain a previous segment, so an unavailable previous value cannot be fabricated. Check known removals before normal serialization. Do not report string assignment for a removal.
- **Listeners.** Keep call signatures, callable `handleEvent`, nullish removal, explicit any, never and union behavior. Erroneous or unknown listener evidence stays incomplete. Neither event names nor documentation imply contextual parameter checking.
- **Content and elements.** Use reliable part context. Recognize renderable primitives, canonical template results, nodes and iterables with usable evidence. A plain number in an element position yields `no-incompatible-type-binding` on the expression. Keep unknown rendering incomplete. Never reclassify a style body as HTML child content.

Resolve constructor identity from the recorded option's declaration, including shadowing, inherited options and paired implementation metadata. Default String conversion, Number conversion, Boolean presence and Object/Array JSON parsing are distinct. A converter with only a proven outbound method does not replace default inbound conversion. A custom function, unknown inbound method or unresolved option cannot justify a type verdict. A custom converter also does not weaken a direct property assignment.

Check ordinary text against string targets after serialization. Treat finite string membership as a conversion constraint derived only from real literal constituents. For typed expressions preserve TS7 literal types and checker assignment where available. For static HTML text use exact decoded token membership in proven finite literal sets. Do not fabricate TS literal nodes or synthesize an assignability engine. A broad string assigned to a finite string union fails the checker comparison. If serialization loses the evidence needed to decide the value, report incomplete conversion. For Number conversion accept numeric values and finite numeric text, reject a proven non-numeric literal or a general string that can include non-numeric values as the documented input policy. The runtime can produce NaN. Distinguish this policy from a compiler error. Unproven structured JSON stays incomplete. Reject plain object serialization without an applicable conversion. Preserve the enumerated ARIA boolean exception. Document the precedence and evidence of every correction.

### Classify directives by identity, part and result

Reserve `no-invalid-directive-binding` for a confirmed directive used in the wrong part or with invalid arity. Check a correctly placed directive's proven output under the receiving part's value rules. For example, `.value=${live(42)}` on an input fails the property type check. Disabling either rule cannot transfer responsibility to the other. Uncertain directive identity or output stays incomplete where required.

Use canonical declarations, including aliased imports and re-exports. Name matching in the legacy synthetic fixtures is insufficient. Pair each relevant legacy example with real Lit imports. A local function named `live` has ordinary semantics. Traverse constraints with path-local cycle detection and analyze alternatives independently. Keep a proven bad outcome and a distinct incomplete branch without multiplying one diagnostic across a union. Do not distribute intersections as alternatives or discard ordinary generic correlations.

| Family                                                                                | Required checks                                                                                                            |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `classMap`, `styleMap`                                                                | Corresponding ordinary name, one interpolation, permitted static surrounding text                                          |
| `live`                                                                                | Single expression in an attribute, property or boolean binding, validate its payload                                       |
| `ifDefined`                                                                           | In the pinned runtime this helper returns the value or `nothing`. Apply that outcome even where legacy rejected it by name |
| `repeat`, `unsafeHTML`, `unsafeSVG`, `unsafeMathML`, `templateContent`, `asyncAppend` | Child placement. Check known argument restrictions where observable, preserve opaque results                               |
| `ref`                                                                                 | Element placement under the analyzer's documented policy                                                                   |
| Other built-ins and custom directives                                                 | Use a proven effective result or report incomplete behavior. Helpers returning ordinary values use the ordinary path       |

For a concrete user directive, a precise `render` result is usable only with proven canonical base delegation and no overriding update or asynchronous behavior that can change the outcome. A resolved concrete override can supply its own reliable effective return type. Opaque wrappers, recursive output, ambiguous overloads and user code with unprovable behavior stay incomplete. Never instantiate a directive. Keep static markup safety ahead of all value classification.

### Keep import reachability separate from discovery

Start at the admitted consumer and follow resolved runtime static imports and re-exports to the actual registration module, with a visited set. Use the current program's module resolution and source identities, including project references and package exports. Explicit type-only edges do not count. A side-effect import is sufficient evidence of a path. Unresolved edges, uncertain emit, declaration-only pairing, ambiguous registrations and relevant dynamic imports prevent a definitive absence claim. Do not guess a registration from the class file or a type map.

A sibling bootstrap can leave the consumer without such a path. Report the missing static path only for a proven registration and sufficiently complete graph. Never hide a known component or change other diagnostics because of this rule. Keep traversal separate from #54. Reverse search and input pruning would change the question being answered.

### Publish on the existing snapshot

Collect tag needs for enabled rules, including slots and static attributes, before the final semantic pass. Enrich only necessary components. Adopt the returned view from the operation's own enrichment and check its generation before publishing. Reuse unchanged immutable documents only. Cache repeated lookups per leased operation by canonical identity and access role. Preserve cancellation, settling of parallel requests, eviction and successor isolation. A changed import, declaration or converter can invalidate semantics even when the template text is identical.

Use `error | warning` for the host-safe diagnostic severity. Update `packages/analyzer-cli/src/commands/check.ts` and `report.ts` to count errors and warnings separately and classify exit status by errors. Keep the existing zero-warning report shape where possible. Map both levels in `packages/vscode-extension/src/host/providers.ts` and clear expired results through the current version checks. Shared fixtures at the repository root compare CLI and Problems. The extension stays independent of the CLI.

## Risks / Trade-offs

- **Partial HTML knowledge** → Verify current DOM, missing-lib, augmented and shadowed controls. Mark unsupported mappings incomplete. Never infer a property from a same-spelled attribute.
- **Increased checker traffic** → Avoid unrelated enrichment and disabled import walks. Reuse operation-local lookups. Measure cold, warm and edit behavior before and after each meaningful stage.
- **Additional diagnostics on existing inputs** → Keep deduplication and suppression deterministic. Record old and new expectations separately in the parity matrix with regression evidence.
- **Large change** → Use the ordered groups in `tasks.md` as review checkpoints. Each group retains the working hosts and the existing snapshot contract.

## Migration Plan

First support both severities end to end. Then introduce configurable dispatch, native and component targets, conversion and directive handling, structural and declaration checks, and import diagnostics. Verify default behavior at every stage. Keep the shipped policy as the single source of rule levels. Consumers matching the old toggle target ID must switch to `no-invalid-boolean-binding`. Revert a failed group with its fixtures and keep previously verified groups intact. No persistent state migration is needed.
