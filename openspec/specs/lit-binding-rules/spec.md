# lit-binding-rules Specification

## Purpose

Define which Lit markup, component declarations and binding values the shared analyzer checks, how it reports missing evidence and how callers control diagnostics.

## Requirements

### Requirement: Shared rule policy

The core SHALL preserve the legacy default and strict profiles for the built-in IDs below. Each session SHALL select the default profile unless `strict` is true, then apply its own optional `rules` overrides. Each override SHALL replace the selected level with `off`, `warn` or `error`, including for a rule initially off. The resolved policy SHALL remain immutable for that session. Disabled rules emit nothing. `warn` emits severity `warning`.

#### Scenario: Errors in both profiles

- **WHEN** either profile is selected without overrides
- **THEN** `no-boolean-in-attribute-binding`, `no-complex-attribute-binding`, `no-expressionless-property-binding`, `no-incompatible-type-binding`, `no-invalid-attribute-name`, `no-invalid-boolean-binding`, `no-invalid-directive-binding`, `no-invalid-tag-name`, `no-noncallable-event-binding` and `no-nullable-attribute-binding` are errors
- **AND** `no-missing-generic-element-type-definition` is an error in both profiles and accepts the same level overrides

#### Scenario: Warnings and CSS ownership

- **WHEN** defaults change to strict
- **THEN** `no-incompatible-property-type` and `no-unclosed-tag` change from warning to error and `no-unintended-mixed-binding` stays a warning
- **AND** `no-invalid-css` reports stylesheet service findings as warnings and errors respectively

#### Scenario: Opt-in checks

- **WHEN** defaults change to strict
- **THEN** `no-missing-import`, `no-property-visibility-mismatch`, `no-unknown-attribute`, `no-unknown-property`, `no-unknown-slot` and `no-unknown-tag-name` change from off to warning
- **AND** `no-legacy-attribute`, `no-missing-element-type-definition` and `no-unknown-event` remain off until explicitly enabled

#### Scenario: Enable a rule disabled by the default profile

- **WHEN** a default session sets `no-missing-import` to `warn` and a consumer has no static path to a known registration in a complete graph
- **THEN** it reports one warning while an unconfigured session analyzing the same input reports no missing-import diagnostic
- **AND** setting that override to `error` in a third session reports an error without changing the other sessions or any unrelated level

#### Scenario: Override and validation

- **WHEN** a strict session disables `no-unclosed-tag` and sets `no-unknown-event` to `error`
- **THEN** those levels take precedence even after the caller mutates its options, with no effect on a concurrent default session
- **AND** an unregistered rule ID, invalid level or non-boolean strict setting rejects session creation with the offending option identified

### Requirement: Common rule execution

The core SHALL apply the same policy, diagnostic collection, suppression and snapshot guarantees to every active rule definition. Built-in coverage includes the 23 legacy IDs and the generic registration rule. The common execution path MUST NOT depend on a closed list of those IDs. This change requires no public custom-rule API.

#### Scenario: Additional definition uses the same policy and collector

- **WHEN** an internal test supplies a definition outside the built-in list and enables it with a session override
- **THEN** its finding carries its own ID, resolved severity and original UTF-16 range and follows the same ordering, deduplication and HTML suppression as built-in findings
- **AND** a session without that definition rejects its ID as an override

#### Scenario: Additional definition finishes after supersession

- **WHEN** an additional check is still reading the captured snapshot when analysis is cancelled or the current view is replaced
- **THEN** its pending work retains the same snapshot until settled and no partial or stale findings are published

### Requirement: Diagnostic identity and suppression

Each diagnostic SHALL have one rule ID, original source file, half-open UTF-16 range, severity and message. Results SHALL be deterministic across eager and lazy analysis, ordered by position, end and rule ID. Suppression SHALL affect only diagnostics. It MUST NOT erase documents, features, independent findings or coverage issues.

#### Scenario: Local HTML ignore

- **WHEN** a static HTML comment containing the standalone token `@ts-ignore` precedes an element in the same sibling list
- **THEN** diagnostics on the next explicit element and its HTML subtree are suppressed, across whitespace and comments, once
- **AND** later siblings, a separately extracted nested template and declaration diagnostics remain eligible
- **AND** a string in an expression, an interpolated comment, an unrelated TypeScript comment or a marker in CSS cannot introduce that suppression

#### Scenario: Independent causes and precedence

- **WHEN** several checks could describe the same malformed part
- **THEN** report the structural failure before attempting a value verdict and prefer a placement or specialized attribute diagnostic over a generic mismatch for the same cause
- **AND** disabling the responsible ID never rebrands its failure under a fallback ID
- **AND** independent missing-import and value errors on an otherwise reliable element can coexist

#### Scenario: Original source targets

- **WHEN** a finding follows a CRLF, a non-BMP character or a template escape
- **THEN** named bindings highlight the original name without its modifier, tag findings highlight the opening name and expression-only child or element findings highlight the expression
- **AND** declaration findings identify the offending declaration token, with the original enclosing raw span for an escape and no guessed location for an uncertain node

### Requirement: DOM and component target resolution

The core SHALL resolve native HTML properties and inherited DOM members through the current project's TS7 types. It SHALL distinguish property names, HTML attributes and effective component aliases. Explicit component declarations take precedence. An unavailable write type, missing library or ambiguous target MUST NOT be replaced with a guessed type.

#### Scenario: Native HTML writes

- **WHEN** the current project includes the standard DOM declarations and an input binds `.value` to a string then a number and `?disabled` to a boolean then a number
- **THEN** the two numbers each produce one `no-incompatible-type-binding` at the corresponding name and the valid alternatives produce none
- **AND** a local type alias named `HTMLElementTagNameMap` cannot replace the global mapping

#### Scenario: Inherited DOM member and override

- **WHEN** a registered custom element inherits `HTMLElement.popover` as `string | null` and binds a number
- **THEN** the binding fails using the actual inherited type even if discovery omitted platform members
- **AND** an effective component override or setter wins, and an unavailable or readonly override cannot fall through to a writable base

#### Scenario: Missing platform evidence

- **WHEN** the project omits DOM declarations, or a scoped registration is ambiguous
- **THEN** affected targets are incomplete without a fabricated error, a second program or a false unknown-name diagnostic
- **AND** membership in a global tag type map alone cannot prove runtime registration

#### Scenario: Exact alias and disabled mapping

- **WHEN** `readOnly` maps to `is-read-only`, is subsequently disabled, or overrides a base mapping with unresolved options
- **THEN** `.readOnly` keeps its checker type, while only a proven effective attribute can supply a component conversion target
- **AND** neither `?readOnly` nor the superseded alias silently resolves through the property name
- **AND** a genuinely independent platform attribute retains its own semantics

### Requirement: Shared HTML and component target evidence

Core SHALL resolve HTML vocabulary, element namespace, native attribute identity, reflected property, conversion and effective component alias as shared binding evidence. Attribute names MUST NOT be inferred from DOM properties alone, and HTML evidence MUST NOT leak into SVG targets.

#### Scenario: Native and custom vocabulary share one lookup

- **WHEN** target resolution and editor features inspect a tag-specific native attribute, a global attribute or a session-local HTML attribute
- **THEN** they receive the same applicable name, documentation, value constraints and conversion evidence for the receiving element
- **AND** a tag-local name does not become valid on an unrelated element, while reflected property identity and inbound conversion remain distinct from attribute identity

#### Scenario: Namespaces and presence names retain their semantics

- **WHEN** analysis encounters a `data-*` presence binding or the same spelling in HTML and SVG
- **THEN** the applicable namespace and attribute evidence determine the result without treating every DOM property as an HTML attribute or applying HTML vocabulary to SVG
- **AND** an unavailable receiver or platform library remains incomplete rather than becoming a guessed known or absent target

#### Scenario: An inherited alias has one effective target

- **WHEN** a component inherits a field whose configured attribute alias differs from its property name
- **THEN** diagnostics and markup features resolve that spelling to the same backing member with HTML casing normalization only where applicable
- **AND** a displaced or disabled alias is not restored through the property name, and unavailable member or conversion evidence does not erase the independently known name

### Requirement: Explicit event name evidence

Core SHALL distinguish known, proven-absent and unavailable event evidence. While `no-unknown-event` is active, it SHALL report only proven absence and unavailable evidence SHALL produce coverage without a speculative name diagnostic. Disabling that name check SHALL skip its coverage work.

#### Scenario: Documented and platform events are known

- **WHEN** an expression-only listener names an applicable declared, inherited, dispatched, native or session-local documented event
- **THEN** its event evidence is known and produces no `no-unknown-event` diagnostic
- **AND** listener callability remains an independent check and event names retain their case-sensitive spelling

#### Scenario: Complete evidence proves an event absent

- **WHEN** component and applicable platform evidence are complete and none contains the requested event name
- **THEN** the event evidence is absent and enabled `no-unknown-event` identifies the original name excluding `@`
- **AND** disabling the rule suppresses only that diagnostic and does not change the underlying event evidence or listener checks

#### Scenario: Positive evidence survives incomplete component documentation

- **WHEN** one component has incomplete event documentation and bindings name an applicable native `click`, a confirmed component `custom` event and an unmatched `unknown` event
- **THEN** `click` and `custom` are known without name-check coverage issues, while only `unknown` is unavailable
- **AND** the unmatched name receives no speculative unknown-event diagnostic

#### Scenario: Documentation coverage is incomplete without a positive match

- **WHEN** no applicable source establishes the requested event name and component event documentation or another required event source is incomplete
- **THEN** the event evidence is unavailable, no unknown-event warning is issued and the active name check is reported as incomplete
- **AND** independently eligible completion, hover and definition evidence remains available with the rule enabled or disabled

#### Scenario: Name-check coverage follows rule activity and suppression

- **WHEN** an unmatched event has unavailable name evidence and a valid listener
- **THEN** `no-unknown-event: off` produces neither a name diagnostic nor its coverage issue
- **AND** `warn` or `error` produces the coverage issue without a name diagnostic, and HTML suppression also leaves that coverage issue intact
- **AND** independent listener callability checking continues in every configuration

### Requirement: Property assignments and boolean toggles

The checker SHALL decide property writes against the effective write type, including type arguments verified for that tag. Boolean bindings SHALL check a boolean-capable target and the existing strict source policy independently. The target rule SHALL own a proven non-boolean target. A proven bad source for a valid target SHALL use `no-incompatible-type-binding`. One toggle MUST NOT produce duplicate type errors.

#### Scenario: Literal union and generic property

- **WHEN** a property declared as `'compact' | 'full'` has `type: String` or a converter
- **THEN** `.mode` accepts `'compact'` and rejects `'other'` with the declared union intact
- **AND** a generic member instantiated as `number` receives the same checker verdict as a direct assignment, while an unavailable generic setter substitution is incomplete

#### Scenario: Invalid boolean target owns the diagnostic

- **WHEN** an input binds `?type=${true}` or `?type=${123}`
- **THEN** each produces only `no-invalid-boolean-binding` on `type`, and switching that rule off emits neither a target error nor a replacement source error for that invalid target
- **AND** a valid `?disabled` target accepts boolean, null and undefined and rejects a numeric value under both profiles

#### Scenario: Proven boolean conversion

- **WHEN** an explicitly aliased reactive boolean property uses the built-in Boolean converter
- **THEN** its alias is a valid toggle target and a string source fails at the alias
- **AND** an unresolved custom conversion cannot establish toggle compatibility from a property's spelling alone

#### Scenario: Default argument for arrays and callbacks

- **WHEN** the global tag map declares `item-list` as `ItemList` with `T = string`, `items: T[]` and `getItems: () => T[]`
- **THEN** the string array and callback returning it pass, and the number array and callback returning it each produce one `no-incompatible-type-binding` on the original `items` or `getItems` token with target `string[]` or `() => string[]`
- **AND** these verdicts agree with assignments to `HTMLElementTagNameMap['item-list']` in the same project and disabling the rule produces no substitute diagnostic

#### Scenario: Multiple instances of the same declaration

- **WHEN** two tags map to the same generic class with different concrete arguments, including through a type alias
- **THEN** inherited and own fields use the argument of the receiving tag in either lookup order
- **AND** a concrete subclass with a fixed base argument keeps its effective inherited writes even without a tag map entry

#### Scenario: A registration does not require an export

- **WHEN** the class registered in the default argument example has no module export
- **THEN** eager and lazy analysis agree on both valid and invalid property writes
- **AND** replacing the mapping with another owner's type cannot supply a field target for the original class
- **AND** a module-local lookalike alongside a valid global mapping cannot hide a mismatch on a dependent field or an independent field, while a genuine second definition leaves the conflicting target incomplete

#### Scenario: Generic auto-accessor

- **WHEN** a class exposes `accessor items: T[]` and the verified global instance gives `T` the default `string`
- **THEN** a string array passes and a number array fails on `items` against `string[]`, as in direct assignment
- **AND** a missing mapping leaves every property binding on this generic component incomplete, including a fixed auto-accessor
- **AND** with a verified mapping, an exposed error in the field leaves that write incomplete, while a usable reduced type retains the checker verdict and a fixed auto-accessor keeps its mismatch

#### Scenario: Default changes and reverts

- **WHEN** an edit changes the default from `string` to `number` and then restores it
- **THEN** the CLI and editor reverse the accepted and rejected bindings after the edit and restore their original findings after the revert
- **AND** independent mismatches remain on their original names throughout

### Requirement: Ordinary attributes and conversion

The core SHALL check ordinary attribute values after accounting for serialization and the proven inbound conversion. A JS property alone MUST NOT imply a reactive attribute. Runtime conversion metadata MUST NOT widen declared types. The analyzer SHALL report incomplete evidence where conversion, a literal constraint or an inbound target cannot be established.

#### Scenario: Numeric and string conversions

- **WHEN** a reactive numeric attribute uses the built-in Number conversion
- **THEN** numbers and proven numeric strings pass, while a general string, a non-numeric literal or a union containing one yields `no-incompatible-type-binding` under the numeric-input policy
- **AND** the same number is valid on a string attribute through serialization but invalid as a direct write to a string property

#### Scenario: Default string and finite values

- **WHEN** a reactive string union uses default or explicit String conversion
- **THEN** an allowed literal succeeds and a disallowed literal fails for both static text and an expression with a proven literal type
- **AND** a literal union expression is checked across all alternatives, a broad string expression fails against the finite target and unavailable conversion evidence is reported separately

#### Scenario: Presence, nullable values and removal

- **WHEN** checking `disabled`, `disabled=""`, `disabled=${false}`, `aria-expanded=${false}` and `title=${possiblyNull}` where the last value is `string | null`
- **THEN** static presence and the enumerated ARIA value pass, the ordinary boolean misuse gets `no-boolean-in-attribute-binding` and the nullable title gets `no-nullable-attribute-binding`
- **AND** ordinary nullish interpolation commits empty text in this runtime, while `nothing` removes the attribute without a nullable, complex or type error

#### Scenario: Complex value and unknown converter

- **WHEN** an object is passed directly to a plain text attribute, or a primitive is passed to a proven complex-only target without suitable conversion
- **THEN** `no-complex-attribute-binding` identifies the unsafe serialization
- **AND** a custom or unresolved inbound converter, or unproven JSON shape for Object or Array conversion, produces incomplete conversion evidence instead of an assumed assignment
- **AND** a proven converter with only `toAttribute` uses Lit's default inbound behavior and no user function runs

#### Scenario: Mixed ordinary attribute

- **WHEN** a text attribute contains static text and several primitive interpolations
- **THEN** it is analyzed as one serialized value with expression identity preserved, and a definite `nothing` in any segment removes the entire attribute
- **AND** a normally composed title does not receive a blanket unsupported issue, while an unprovable conversion remains incomplete

### Requirement: Lit values and directive placement

Canonical Lit values SHALL be identified by declaration provenance across imports, aliases, re-exports, constraints and unions. The core SHALL apply part-specific outcomes without executing directives. Only a proven placement or arity violation of an actual directive SHALL yield `no-invalid-directive-binding`. Ordinary incompatible element values SHALL yield `no-incompatible-type-binding`. Unknown results SHALL remain incomplete even for a directive with a familiar name.

#### Scenario: Sentinel outcomes by part

- **WHEN** canonical `noChange` is the only expression of a part
- **THEN** no new write or listener is checked, and in a mixed value a retained segment is never invented
- **AND** `nothing` clears child content, removes an ordinary or boolean attribute, removes a listener and writes `undefined` for a property
- **AND** the property write fails exactly when the current checker rejects `undefined`, including under the project's nullability settings

#### Scenario: Known alternatives survive a sentinel

- **WHEN** a numeric property receives `number | typeof noChange` or `string | typeof noChange`
- **THEN** the first is accepted and the second produces one incompatible write
- **AND** adding an opaque directive branch retains its own incomplete evidence without hiding a proven bad alternative or comparing the wrapper itself

#### Scenario: Attribute directives

- **WHEN** canonical `classMap` and `styleMap` are the sole interpolation of their respective ordinary `class` and `style` attributes, including allowed static text
- **THEN** placement succeeds, while a wrong name, property modifier or additional interpolation fails
- **AND** `live` accepts only a single expression in an attribute, property or boolean part and passes its value through the corresponding binding check

#### Scenario: Conditional and child directives

- **WHEN** `ifDefined` wraps a nullable attribute value
- **THEN** nullish alternatives follow `nothing` and present values remain checkable
- **AND** outside an attribute the same helper follows the pinned Lit return semantics
- **AND** canonical `repeat` and `unsafeHTML` in child position pass placement but the same directives in an attribute fail

#### Scenario: Element and user directives

- **WHEN** an element position contains canonical `ref`, a plain number or an opaque user directive
- **THEN** `ref` is valid, the number produces only `no-incompatible-type-binding` on the expression and the opaque directive reports incomplete behavior
- **AND** a user directive with a provable effective result is checked against its receiving part, while unknown updates, cycles and unmodeled built-ins never imply compatibility

#### Scenario: Independent overrides for element values and directive placement

- **WHEN** one element position contains `${42}` and another contains a canonical child-only `${repeat(items, renderItem)}`
- **THEN** with both checks enabled the number gets only `no-incompatible-type-binding` and the misplaced directive gets only `no-invalid-directive-binding`
- **AND** disabling the type rule leaves only the directive finding, while disabling the directive rule instead leaves only the number finding
- **AND** disabling both yields neither finding

#### Scenario: Valid placement with an incompatible value

- **WHEN** an input's string property receives `.value=${live(42)}` through canonical `live` in a single expression
- **THEN** the incompatible number yields only `no-incompatible-type-binding` even if the directive rule is off
- **AND** disabling the type rule leaves no placement or arity finding

#### Scenario: Content semantics

- **WHEN** child positions contain text, a number, a template result, an iterable of renderable values, null or a DOM node
- **THEN** these values are supported without a blanket unsupported-child issue
- **AND** a proven element-only directive in content fails placement and a value with uncertain rendering is incomplete
- **AND** markup inside style regions never receives HTML child rules

### Requirement: Listener callability

Event bindings SHALL accept functions (including the global `Function` type and aliases of it), objects with callable `handleEvent` and Lit removal values. The core SHALL test every relevant union branch. Event documentation MUST NOT establish callback inference, parameter compatibility or `CustomEvent.detail` checking.

#### Scenario: Independent event name and handler

- **WHEN** a documented event is bound to a function, a callable listener object or a union of either with null
- **THEN** callability succeeds without asserting a contextual payload type
- **AND** a numeric branch yields `no-noncallable-event-binding` on the event name, an erroneous method type remains incomplete and missing event metadata does not block the listener check

#### Scenario: Broad and non-callable listeners

- **WHEN** a template binds the global `Function`, a type alias of it, a nullable broad listener, an explicit function, a callable listener object and a number
- **THEN** only the number yields `no-noncallable-event-binding`, an error on the original event name excluding `@` in default and strict CLI reports
- **AND** a union of `Function` with a number still fails, and disabling the rule removes its findings without replacement diagnostics
- **AND** accepting a broad callback establishes no payload or parameter compatibility

#### Scenario: Changing the handler in an open file

- **WHEN** an unsaved edit changes the annotation of an accepted global `Function` listener to `number` and a later edit restores it
- **THEN** the editor adds the listener error at the affected name and clears it on repair while retaining a separate numeric listener error

### Requirement: Structural and documented API diagnostics

The core SHALL check reliable markup and names against the applicable HTML and component evidence. Undocumented or incomplete metadata MUST NOT be treated as proof of absence. Uncertain syntax MUST NOT cascade into speculative semantic errors.

#### Scenario: Absent expressions and accidental text

- **WHEN** a completed property, boolean or event binding has no expression
- **THEN** `no-expressionless-property-binding` identifies its name
- **AND** an accidental unmatched quote or brace appended to an interpolation gets `no-unintended-mixed-binding`, while an intentional percentage suffix and the separator in `<input .value=${text}/>` do not

#### Scenario: HTML recovery and legacy syntax

- **WHEN** a completed template has an unclosed non-void element requiring an end tag
- **THEN** `no-unclosed-tag` identifies its opening name, respecting void elements and optional HTML end tags
- **AND** if enabled, `no-legacy-attribute` detects Polymer suffixes and static double-brace bindings without matching Lit interpolations
- **AND** unfinished input and uncertain static markup retain conservative recovery

#### Scenario: Unknown public names

- **WHEN** complete evidence excludes a requested tag, property, attribute or event and its rule is enabled
- **THEN** the matching `no-unknown-tag-name`, `no-unknown-property`, `no-unknown-attribute` or `no-unknown-event` identifies the original name
- **AND** a missing tag suppresses dependent unknown-member errors, while applicable global attributes, `data-*`, supported ARIA names and known DOM events are recognized
- **AND** a required but unavailable semantic check stays incomplete even with the corresponding name rule off

#### Scenario: Slots belong to the receiving component

- **WHEN** a component documents only a named `header` slot and `no-unknown-slot` is enabled
- **THEN** a direct child with `slot="header"` passes and a different literal name or missing default slot is reported on the slot value or child name respectively
- **AND** grandchildren, dynamic names and absent slot documentation do not establish an unknown slot

### Requirement: Source-local component checks

The core SHALL diagnose proven declaration mistakes only in the requested eligible source, including files without templates. It MUST NOT publish declaration diagnostics on consumers or on dependencies. Option evidence SHALL stay separate from TS7 member types. The built-in `Array` converter SHALL accept mutable and readonly tuple values under the same union policy as arrays. Converter compatibility MUST NOT relax TypeScript checks on direct property writes.

#### Scenario: Registration and attribute names

- **WHEN** a project declares a custom element name lacking the required hyphen or a reactive attribute name containing whitespace
- **THEN** `no-invalid-tag-name` or `no-invalid-attribute-name` identifies the offending declaration even when discovery discarded it
- **AND** valid names and unresolved computed names produce no invented violation

#### Scenario: Configuration and visibility

- **WHEN** a string property has `type: Number` or a numeric reactive property omits a needed conversion
- **THEN** `no-incompatible-property-type` identifies the proven mismatch
- **AND** a matching constructor, a string literal union using String, a disabled attribute or an uncertain custom converter does not trigger that mismatch
- **AND** when enabled, `no-property-visibility-mismatch` flags a private public-facing property or publicly exposed internal state and accepts matching visibility

#### Scenario: Global type registration

- **WHEN** an enabled `no-missing-element-type-definition` checks a concrete global custom-element registration in an eligible TypeScript implementation
- **THEN** a missing global `HTMLElementTagNameMap` entry for a non-generic class is reported and an entry in another included declaration file satisfies the rule
- **AND** JavaScript sources, scoped registrations and unavailable map evidence do not cause this diagnostic

#### Scenario: Array converter on a writable tuple property

- **WHEN** a Lit component declares writable reactive fields with the built-in `Array` converter for mutable and readonly tuples, mutable and readonly arrays, and a number named `bad`
- **THEN** only `bad` produces `no-incompatible-property-type`, on its original `Array` token, as a warning by default, an error in strict mode, and no diagnostic with the rule off
- **AND** the CLI and editor preserve the same source range and configured severity

#### Scenario: Tuple shapes, alternatives and safeguards

- **WHEN** the rule checks aliases, optional or rest elements, nullable tuples or a union with a tuple alternative
- **THEN** those types are compatible with `Array`
- **AND** a non-array object with a `length` property or a union of known incompatible alternatives still triggers the mismatch
- **AND** disabled attributes, custom inbound converters and uncertain type evidence produce no speculative mismatch

#### Scenario: Direct tuple writes

- **WHEN** a binding writes to such a tuple property
- **THEN** the analyzer accepts matching tuples and rejects incompatible lengths, element types or readonly-to-mutable writes according to TypeScript, independently of converter diagnostics

#### Scenario: Registration of the same generic declaration

- **WHEN** an enabled `no-missing-element-type-definition` checks an exported or module-local registered class and the global map references that generic declaration with defaulted or explicit arguments, including through a type alias
- **THEN** the rule accepts the registration in both discovery modes without requiring the open instance to be assignable to its specialization
- **AND** for an unambiguous owner an incompatible interface still produces the source-local registration diagnostic, while conflicting owners remain excluded

#### Scenario: Missing mapping for a generic class

- **WHEN** a valid global TypeScript registration names an unambiguous class with its own type parameters, including defaulted parameters, and the available global map has no entry for the tag
- **THEN** `no-missing-generic-element-type-definition` reports once at the original tag literal, even without templates, and explains that a global `HTMLElementTagNameMap` entry supplies the type arguments for property bindings
- **AND** the general registration rule never duplicates or takes over this missing-entry diagnostic, even when the generic rule is muted
- **AND** muting or downgrading the rule does not change binding coverage or move the registration diagnostic to a consumer

#### Scenario: Registration exclusions

- **WHEN** the registration is scoped, invalid, ambiguous, in JavaScript or a declaration file, or the global map itself is unavailable
- **THEN** the generic rule makes no missing-entry claim
- **AND** ordinary classes, concrete subclasses and tags with existing global entries are outside this rule

### Requirement: Import checks are independent of discovery

When enabled, `no-missing-import` SHALL check static reachability of a known custom element's registration from the template file. This check SHALL leave project-wide visibility, semantic checks and editor features unchanged. It MUST NOT claim proof of execution or absence of runtime registration.

#### Scenario: Direct and transitive paths

- **WHEN** a registration is local, directly side-effect imported, or reachable through static runtime imports and re-exports including cycles
- **THEN** the tag has no missing-import diagnostic

#### Scenario: Registration in a sibling module

- **WHEN** a different project entry registers the element and the complete consumer graph has no runtime path, including a consumer with only a type-only import
- **THEN** the enabled rule identifies the opening tag once and binding diagnostics and property features still use the component
- **AND** changing only an intermediary import in an overlay can clear and restore the finding

#### Scenario: Inconclusive registration paths

- **WHEN** only a declaration or type-map entry is known, registration conflicts, or resolution is incomplete or depends on a dynamic import
- **THEN** no definitive missing-import warning is issued and relevant unresolved analysis is distinguished from a verified path

### Requirement: Diagnostic evidence for recovered bindings

Rules SHALL distinguish a confirmed binding, proven absence and incomplete evidence. Only a proven inbound conversion and a current consumer target can establish value compatibility. Existing platform handling, visibility checks, rule settings, suppression and diagnostic precedence SHALL remain in effect.

#### Scenario: An ordinary attribute has a custom inbound converter

- **WHEN** a confirmed name has a custom or unresolved conversion that cannot establish an assignment
- **THEN** the name is recognized and the required conversion check is incomplete
- **AND** no converter is executed and no incompatible-value error is inferred from type text

#### Scenario: A component has incomplete attribute coverage

- **WHEN** an attribute lacks an independent platform match and its component mapping cannot be determined
- **THEN** the unavailable check is reported as incomplete without a speculative unknown-name finding
- **AND** a proven absence under complete coverage still follows the configured unknown-attribute rule

#### Scenario: A property check is independent of recovery

- **WHEN** an invalid property write appears alongside an unverified attribute on the same component
- **THEN** the property diagnostic retains its rule, severity and source range
- **AND** a recovered String conversion does not widen a declared literal union to accept arbitrary strings

#### Scenario: An installed alias replaces a documented alias

- **WHEN** verified configuration now exposes `variant-name` instead of the field's documented `appearance`, coverage is complete and no other target matches
- **THEN** the enabled unknown-attribute rule reports only `appearance` on a template containing both names with valid values
- **AND** disabling the rule suppresses that finding without restoring the old mapping or manufacturing a coverage issue

#### Scenario: An optional implementation and a failed lookup have different coverage

- **WHEN** a valid manifest is the only evidence for the alias and resolution proves no implementation is installed
- **THEN** the rule recognizes the alias and reports only any required conversion check that lacks evidence
- **AND** if the implementation instead resolves but cannot establish the mapping, the independently verified manifest name is still recognized, with the same conversion constraints and no speculative diagnostic
- **AND** a verified rename or explicit disabling alone causes no incomplete check for the displaced name under complete coverage

### Requirement: Session-local HTML vocabulary

Core SHALL accept an immutable per-session vocabulary of configured tags, tag-local and global attributes and events. It SHALL use this positive evidence in unknown-name diagnostics without creating component declarations, inferred properties, runtime registrations, imports, conversions or TypeScript types.

#### Scenario: Name scopes and casing

- **WHEN** a session knows global tag `x-host`, global attribute `tenant`, global event `ready` and an additional `tone` attribute on `button`
- **THEN** the matching names pass their enabled unknown-name rules and `tone` remains unknown on an unrelated native element with complete evidence
- **AND** HTML tag and attribute comparisons use HTML case normalization, while explicit event names retain case
- **AND** when only `ready` is configured and other event evidence is complete, `@ready` passes while `@Ready` receives the enabled unknown-event diagnostic
- **AND** an `onready` attribute in HTML data also supplies event `ready` at that attribute's scope

#### Scenario: Existing member and independent checks

- **WHEN** global HTML data admits an attribute named `count` and a registered component declares a numeric property of the same name
- **THEN** an incompatible property write still produces the core diagnostic at the original name and a valid write passes
- **AND** an explicit component mapping, verified disablement or rename retains precedence for that member
- **AND** an allowed event name with a numeric listener still fails the listener rule and a known global tag alone proves no registration for import checks

#### Scenario: Partial evidence stays partial

- **WHEN** a tag exists only in custom data and a property binding requires an unavailable write type
- **THEN** no unknown-tag diagnostic is reported, the required unsupported check remains incomplete and omitted members alone prove no negative
- **AND** suppression applies to diagnostics only and does not erase the coverage issue

#### Scenario: Session isolation

- **WHEN** two sessions share a project with different vocabularies and the original inputs are mutated after session creation
- **THEN** each session retains its own original behavior in eager and lazy analysis, including repeated calls after an edit
- **AND** sessions without custom data retain their existing defaults

### Requirement: Explicit HTML value constraints

Core SHALL apply supported HTML data choices to otherwise unconstrained ordinary HTML attributes. Applicable global and tag-local text choices SHALL merge independently of input order. Stronger platform and component semantics retain priority. A finite list constrains literal text without authorizing guessed checker assignments. Required unknown checks SHALL remain incomplete.

#### Scenario: Enumerated text

- **WHEN** `tone` allows `dark` and `light` on a button through inline values or a referenced value set
- **THEN** `tone="dark"` passes and `tone="other"` yields one `no-incompatible-type-binding` on the original attribute name with the configured severity
- **AND** equivalent definitions merge without duplicate diagnostics, conflicting lists at the same scope admit the union of documented choices, and an unconstrained definition at that scope prevents an inferred closed list
- **AND** an attribute with no choices accepts ordinary text without an inferred type constraint

#### Scenario: Combine global and tag-local choices

- **WHEN** global `tone` allows `dark` and button-local `tone` allows `light`
- **THEN** a button accepts either value, a div accepts only `dark` and both reject `other` with one incompatibility and no coverage issue
- **AND** either input order and repeated definitions yield the same outcomes

#### Scenario: Open and finite text definitions

- **WHEN** global `tone` allows only `dark` and button-local `tone` has no value constraint
- **THEN** a button accepts arbitrary text and a div still rejects `light`
- **WHEN** the global definition is unconstrained and only the button-local definition lists choices
- **THEN** both elements accept arbitrary text without a finite-set diagnostic or issue

#### Scenario: Stronger evidence survives vocabulary merging

- **WHEN** custom data permits `dir="other"` or opens the value list for a component attribute whose verified String conversion targets `"dark" | "light"`
- **THEN** the platform still rejects the invalid direction and the component still rejects `other`
- **AND** neither result acquires an extra custom-data diagnostic or issue

#### Scenario: Known alternatives and opaque output

- **WHEN** a configured finite `tone` accepts only `dark` and `light` and an ordinary attribute receives a single expression
- **THEN** `"dark" | "light"` passes with no issue, and each of `string` and `"dark" | "other"` yields exactly one `no-incompatible-type-binding` on the name and no coverage issue
- **AND** an opaque directive with unknown output yields only one `unsupported-lit-binding-value` issue
- **AND** a union of `"other"` and that directive yields one incompatibility and one issue, each for its own alternative
- **AND** suppressing or disabling the diagnostic preserves the issue without converting a known incompatibility into incomplete coverage

#### Scenario: Presence and expression checks

- **WHEN** custom HTML data uses the reserved boolean value set `v` for an otherwise unconstrained attribute
- **THEN** a boolean toggle follows existing boolean source rules, including a diagnostic for a numeric expression
- **AND** an unresolvable expression or unprovable mixed serialization alone remains incomplete without a speculative value diagnostic or a synthetic checker type
- **AND** rule disabling, HTML suppression and diagnostic precedence apply exactly as for built-in HTML data

### Requirement: SVG target selection

The core SHALL check SVG names and writes using the current snapshot's global SVG element map, SVG attributes and the existing rule policy in both hosts.

#### Scenario: Strict names and collisions

- **WHEN** strict analysis encounters valid SVG geometry, a misspelled `circel`, HTML and SVG anchors and an HTML `circle`
- **THEN** only the misspelled and out-of-namespace tags receive unknown-element diagnostics on their names
- **AND** the two anchors use distinct property types even in one document, and HTML component registrations remain scoped to HTML

#### Scenario: Invalid writes and incomplete evidence

- **WHEN** SVG has a misspelled attribute, an incompatible property write or a non-callable listener
- **THEN** applicable rules report the original binding names without modifiers
- **AND** absent DOM types leave dependent type checks incomplete without speculative unknown-name errors

### Requirement: Shared project rule levels

The core `./project-settings` export SHALL expose `ruleLevel(id, input)` without a host mode. It SHALL validate the same levels as `ruleProfile` for known rule IDs. The validator SHALL unwrap at most one single-element array and reject unsupported values. Profile selection, aliases and validation of rule IDs SHALL remain shared.

#### Scenario: Project vocabulary

- **WHEN** a caller supplies a supported scalar or an array containing just that scalar
- **THEN** `false`, `0` and `"off"` resolve to `off`, `true`, `1`, `"on"`, `"warn"` and `"warning"` to `warn`, and `2` and `"error"` to `error`

#### Scenario: Host input cannot enable extra spellings

- **WHEN** the value is `"0"`, `"1"`, `"2"`, `"true"`, `"false"`, an array containing one such string, an empty or nested array, or an array with additional options
- **THEN** validation fails with the offending rule identified even if a JavaScript caller supplies an extra third argument
- **AND** an invalid profile yields no partially applied settings
