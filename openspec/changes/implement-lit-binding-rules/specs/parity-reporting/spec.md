# Spec Delta

## MODIFIED Requirements

### Requirement: Explicit rule coverage gaps

The matrix SHALL explain why `no-invalid-attribute-name`, `no-invalid-tag-name`, `no-expressionless-property-binding` and `no-invalid-css` lack local legacy baseline tests and why all three legacy `no-invalid-boolean-binding` scenarios are skipped.

#### Scenario: Missing upstream rule tests

- **WHEN** a reader inspects any of the four IDs without an upstream rule test
- **THEN** the legacy columns state `no upstream fixture` and `pending` rather than linking to a nonexistent local test

#### Scenario: Unimplemented boolean rule

- **WHEN** a reader inspects `no-invalid-boolean-binding`
- **THEN** the record states that the rule ID and scenarios exist but the legacy implementation is absent and all three legacy scenarios are skipped

## ADDED Requirements

### Requirement: Rule ownership and independent TS7 evidence

The parity matrix SHALL account for each of the 23 built-in legacy IDs exactly once, naming its owner, default and strict levels, legacy evidence, TS7 verification status and limitations. A legacy pass, skip or missing test SHALL NOT substitute for an independent TS7 result. An intentional difference SHALL identify its semantic reason and regression fixture.

#### Scenario: Coverage by owner

- **WHEN** auditing the matrix against the built-in rule definitions
- **THEN** 22 IDs belong to the core binding, markup, import or declaration checks with positive and negative TS7 fixtures and configuration coverage
- **AND** `no-invalid-css` belongs to CSS analysis under #9 and remains unverified until separately exercised

#### Scenario: Corrected legacy behavior

- **WHEN** TS7 tests the independent boolean target rule, sentinel removal, nullable serialization and built-in directive behavior
- **THEN** the matrix links the separate expectations and evidence for any corrections, preserving the original fixture outcomes including all three legacy skips
- **AND** the record distinguishes verified listener callability from unverified contextual inference and lists limitations for unresolved converters, directives and native targets
