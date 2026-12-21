## MODIFIED Requirements

### Requirement: Declaration-backed CLI checks

The CLI SHALL use the same verified dependency metadata and checker evidence as core for the selected project. Supplemental reads MUST NOT expand the template selection, start a project for each dependency or change the exit status policy.

#### Scenario: Consumers share one library

- **WHEN** two selected templates use a component whose attribute mapping comes from a linked dependency
- **THEN** the CLI checks both consumers in the selected project and counts only the selected source files
- **AND** a proven incompatible value produces the same diagnostic as core and exit code 1

#### Scenario: A missing artifact prevents a required check

- **WHEN** an optional dependency artifact is unavailable and the only remaining finding is an incomplete binding check
- **THEN** the CLI reports incomplete coverage separately and by default exits 0 without a fabricated error
- **AND** an independently established error still yields exit code 1 and an execution failure still yields exit code 2

#### Scenario: An unchanged declaration spans three runtime outcomes

- **WHEN** a CLI selection uses `appearance` with a valid CEM mapping to `variant` and no independent attribute evidence
- **THEN** a declaration-only install recognizes the alias and reports any missing required conversion separately
- **AND** a denied read or unsupported installed transform retains the independently matched manifest alias, reports remaining gaps and produces no speculative unknown-name or incompatible-value finding
- **AND** a readable implementation that verifies the mapping and String conversion clears those gaps for a compatible string literal

#### Scenario: The installed alias supersedes field documentation

- **WHEN** a JS-only rebuild replaces documented `appearance` with `variant-name` and absence of the old name is proven
- **THEN** the CLI uses the new mapping and follows the same unknown-attribute rule setting and source ranges as core for the displaced name
- **AND** reversing the order of the two consumers does not change the normalized findings or coverage
