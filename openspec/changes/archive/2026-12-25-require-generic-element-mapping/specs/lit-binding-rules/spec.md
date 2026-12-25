## MODIFIED Requirements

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
