## MODIFIED Requirements

### Requirement: Shared rule policy

The core SHALL preserve the legacy default and strict profiles for the built-in IDs below. Each session SHALL select the default profile unless `strict` is true, then apply its own optional `rules` overrides. Each override SHALL replace the selected level with `off`, `warn` or `error`, including for a rule initially off. The resolved policy SHALL remain immutable for that session. Disabled rules emit nothing. `warn` emits severity `warning`.

#### Scenario: Errors in both profiles

- **WHEN** either profile is selected without overrides
- **THEN** `no-boolean-in-attribute-binding`, `no-complex-attribute-binding`, `no-expressionless-property-binding`, `no-incompatible-type-binding`, `no-invalid-attribute-name`, `no-invalid-boolean-binding`, `no-invalid-directive-binding`, `no-invalid-tag-name`, `no-noncallable-event-binding` and `no-nullable-attribute-binding` are errors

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
