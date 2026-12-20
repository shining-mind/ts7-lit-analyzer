# Spec Delta

## ADDED Requirements

### Requirement: Reproducible CLI migration guidance

The project SHALL publish a migration guide from the pinned legacy command to the standalone TS7 CLI. Each compatibility claim SHALL link to executable evidence or an explicit limitation. Intentional differences SHALL state the reason and the observable consequence for the user.

#### Scenario: Migrate a project and CI invocation

- **WHEN** a team migrates a legacy `ts-lit-plugin` project using strict mode, rule overrides, HTML data and a CI warning limit
- **THEN** the guide shows an equivalent `ts7-lit-analyzer` entry in the selected tsconfig, inheritance and override examples, and runnable commands without an installed plugin
- **AND** it maps legacy flags and aliases, records unsupported editor, import-depth, CSS and Closure settings, and distinguishes HTML data from dependency manifests
- **AND** it explains working-directory selection, glob and project eligibility, template identity, one-based exclusive ranges, all formats, output replacement, logging, disablement, quiet counting, file-boundary stopping and statuses 0, 1 and 2

#### Scenario: Separate observed legacy behavior from TS7 policy

- **WHEN** auditing migration claims against the pinned legacy fixture
- **THEN** comparable runs cover project settings, CLI overrides, suppression, warnings, quiet mode, limits and output options on the same saved inputs
- **AND** the guide records the difference for nested relative inheritance and the independent TS7 coverage policy with and without `--fail-on-incomplete`
- **AND** it shows how global and tag-local HTML choices merge, including an unconstrained definition and an unrelated element
- **AND** it explains that legacy folds event names to lowercase while DOM event names are case-sensitive. With only `ready` configured on a target with otherwise complete evidence, the TS7 unknown-event rule accepts `@ready` and reports `@Ready`
- **AND** an unavailable legacy case is labeled explicitly and never counted as a passing TS7 regression
