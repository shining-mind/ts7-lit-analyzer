## ADDED Requirements

### Requirement: Packed project settings contract

The offline consumer SHALL typecheck and execute a client of `@ts7-lit-analyzer/analyzer-core/project-settings` through the installed package's declared exports. It SHALL verify the two-argument validator, the migration from its former optional third argument and the separation between CLI and project inputs.

#### Scenario: An installed host migrates its rule-level parser

- **WHEN** an external client imports the installed validator, converts a textual argument to a supported typed value and passes the rule ID and value
- **THEN** the two-argument call typechecks and returns the expected canonical level
- **AND** the previous three-argument call is rejected by the declarations and an extra JavaScript argument cannot restore string conversion
- **AND** the installed CLI continues to accept the five command-line spellings
