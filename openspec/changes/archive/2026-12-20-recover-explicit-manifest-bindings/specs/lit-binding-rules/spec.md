## MODIFIED Requirements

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
