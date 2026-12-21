## ADDED Requirements

### Requirement: Compiled component editing regression coverage

Public local tests SHALL exercise an installed mixin subclass and unregistered base with separate declarations, JavaScript and re-exports. Both discovery modes and actual editor providers SHALL cover the recovered attributes without relying on private workspaces.

#### Scenario: An installed library is the only source of component bindings

- **WHEN** an offline consumer uses the installed library without its sources or a usable manifest
- **THEN** tests check exact mappings, literal choices, disabled or unknown controls, optional alias expansion and diagnostic parity with CLI
- **AND** tests with a misdirected re-export, invalid identity or missing evidence cannot pass by guessing names

#### Scenario: The editor renders and continues a value

- **WHEN** a real Extension Development Host opens the fixture and edits a direct child's slot and a mapped attribute
- **THEN** tests verify correct automatic requests, current prefixes, exact replacement, event presentation, safely wrappable documentation and complete bounded type details
- **AND** the installed extension runs an equivalent smoke check without depending on network services

#### Scenario: A lone opening delimiter in a multiline start tag

- **WHEN** a real editor inserts a single opening quote after a known attribute's equals sign before an assigned sibling on its own line
- **THEN** the test checks current completions and the entire resulting document for both quote styles, including a rapidly typed prefix
- **AND** negative tests preserve uncertain boundaries and still reject unrelated malformed markup
