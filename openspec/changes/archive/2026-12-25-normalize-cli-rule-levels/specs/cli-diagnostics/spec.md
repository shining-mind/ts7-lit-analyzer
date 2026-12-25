## ADDED Requirements

### Requirement: Command-line rule level conversion

The CLI SHALL convert only the exact arguments `false`, `true`, `0`, `1` and `2` to the corresponding Boolean or number before shared validation. It SHALL preserve supported textual levels and validate each occurrence. Only explicit overrides SHALL apply, after successful project validation.

#### Scenario: Equivalent flags and saved levels

- **WHEN** a caller sets `--rules.no-unknown-event` to any of the five spellings using a space or equals sign
- **THEN** the resulting event diagnostics match a project using the corresponding typed value or a single-element array containing it
- **AND** the last valid assignment wins over earlier valid flags and configured levels for this rule alone

#### Scenario: Saved profile parity

- **WHEN** both hosts analyze the same saved files in one project with valid shared settings, no explicit overrides and no host-specific inputs
- **THEN** CLI and editor agree on file, rule ID, severity, message and original UTF-16 range before presentation filters

#### Scenario: Text in a saved profile

- **WHEN** the saved rule contains a string spelling of a Boolean or number, directly or inside a single-element array, and a valid CLI override targets that rule
- **THEN** the CLI identifies the project and invalid rule on stderr, exits 2, emits no completed report and preserves an existing report file

#### Scenario: Invalid flag independent of settings

- **WHEN** a valid project receives an invalid flag value such as `02`, `TRUE`, ` 2` or `[2]` even before another valid occurrence
- **THEN** the command identifies the rule and invalid input on stderr, exits 2 and publishes no report
