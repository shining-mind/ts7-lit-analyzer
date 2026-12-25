## ADDED Requirements

### Requirement: Shared project rule levels

The core `./project-settings` export SHALL expose `ruleLevel(id, input)` without a host mode. It SHALL validate the same levels as `ruleProfile` for known rule IDs. The validator SHALL unwrap at most one single-element array and reject unsupported values. Profile selection, aliases and validation of rule IDs SHALL remain shared.

#### Scenario: Project vocabulary

- **WHEN** a caller supplies a supported scalar or an array containing just that scalar
- **THEN** `false`, `0` and `"off"` resolve to `off`, `true`, `1`, `"on"`, `"warn"` and `"warning"` to `warn`, and `2` and `"error"` to `error`

#### Scenario: Host input cannot enable extra spellings

- **WHEN** the value is `"0"`, `"1"`, `"2"`, `"true"`, `"false"`, an array containing one such string, an empty or nested array, or an array with additional options
- **THEN** validation fails with the offending rule identified even if a JavaScript caller supplies an extra third argument
- **AND** an invalid profile yields no partially applied settings
