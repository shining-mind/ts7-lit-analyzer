# Spec Delta

## MODIFIED Requirements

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
- **THEN** a missing matching global `HTMLElementTagNameMap` entry is reported and an entry in another included declaration file satisfies the rule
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
