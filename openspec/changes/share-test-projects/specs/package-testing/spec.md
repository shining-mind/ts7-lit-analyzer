## ADDED Requirements

### Requirement: Test placement and isolated projects

Package unit tests SHALL live beside the module or test helper they exercise. Integration and product scenarios SHALL retain their own selection. Shared setup SHALL support isolated, disposable TypeScript projects.

#### Scenario: Focus on one module

- **WHEN** a contributor runs a package unit suite
- **THEN** it discovers colocated tests without launching a real analyzer project
- **AND** tests remain typechecked and absent from published outputs

#### Scenario: Reproduce a malformed project

- **WHEN** two tests request projects containing invalid configuration, broken metadata or competing registrations
- **THEN** each can write its own files without changing another project or the pinned historical fixture
- **AND** setup preserves malformed contents, rejects writes outside the project and cleans up on failure

#### Scenario: Exercise alternate package layouts

- **WHEN** a focused test needs a declaration-only, JavaScript-only, dual or re-exported dependency
- **THEN** its disposable project can reproduce the package layout without a separate persistent package collection
- **AND** the tests verify declared type precedence, JavaScript registration evidence and canonical identity through a real linked re-export

#### Scenario: Cover a confirmed user regression

- **WHEN** a confirmed user bug is fixed
- **THEN** a unit or integration test reproduces it at the responsible layer and verifies the fix and edge cases
- **AND** the reference project or a disposable variant demonstrates a representative case through applicable end-to-end and manual checks

### Requirement: Package ownership of tests and shared fixture inputs

Packages SHALL own their tests, selection and host-specific helpers. They MUST NOT maintain persistent fixture projects inside packages. Current product checks SHALL use the shared reference project or isolated copies. Focused layouts and clean installation consumers SHALL be created on demand. Only explicit historical checks may use the optional historical project.

#### Scenario: Exercise a package independently

- **WHEN** a contributor runs a package suite without any package-local fixture project
- **THEN** it prepares its required inputs and runs its existing scenarios independently
- **AND** the extension package runs without building, importing or executing the analyzer CLI and verifies editor behavior in a real host
- **AND** workspace CLI and editor comparisons and performance measurements retain their own selection

#### Scenario: Start a real multi-root editor session

- **WHEN** the extension test launcher starts a fresh multi-root workspace
- **THEN** the host sees the application and referenced library, an independent configured project and files without a project configuration from startup
- **AND** routing, startup, cross-project changes and independent work checks exercise those distinct project boundaries
- **AND** edits remain isolated between runs and the launcher releases temporary files after host exit or failed setup or launch

#### Scenario: Retire the extension fixture directory

- **WHEN** the former extension fixture directory is absent from a clean checkout
- **THEN** the extension, installed VSIX, cross-host and benchmark entry points retain their scenarios without silently skipping or duplicating checks
- **AND** published packages and the VSIX contain no relocated test drivers or fixture inputs

### Requirement: Removable historical inputs

Current workflows SHALL operate with the entire historical directory absent. Only explicitly requested historical evidence may depend on it. The project SHALL preserve equivalent current regression checks independently.

#### Scenario: Start without the historical directory

- **WHEN** a clean checkout omits the entire historical directory before the first frozen install
- **THEN** installation, build, type checking, lint, formatting, data regeneration, current package and workspace tests, installed products, manual preview, editor checks, benchmarks and paired comparisons work without configuration changes
- **AND** no current case disappears, becomes skipped or silently falls back to another checkout
- **AND** setup never recreates the historical directory or installs the old analyzer

#### Scenario: Reproduce historical evidence explicitly

- **WHEN** the pinned inputs are present and a developer requests historical verification
- **THEN** the upstream suite, original CLI input and historical scope and analyzer comparisons remain reproducible
- **AND** attribution, intentional skips and unexpected mismatches remain independently identifiable

### Requirement: Shared reference workspace

The local CLI, editor, manual and performance checks SHALL share a checked-in reference workspace with independent applications, a pinned external component library, source and compiled components, project references, inherited configuration, generics, mixins, declaration maps, CEM, Lit markup and styles.

#### Scenario: Inspect the same source by hand

- **WHEN** a contributor installs pinned dependencies and builds the required libraries
- **THEN** the checked-in folder opens directly in VS Code and through F5 in an Extension Development Host without generating application source
- **AND** application examples live under `apps/` and shared libraries under `packages/`. Setup creates only the required installed layouts and build outputs
- **AND** a local browser preview renders the product flows with deterministic data, direct external controls and local wrappers
- **AND** intentional negative examples are independently selectable from the valid product screens

#### Scenario: Isolate mutable runs and exercise scaling

- **WHEN** two automated runs prepare the reference workspace with installed dependencies
- **THEN** each uses the same default inputs without a size profile and can edit sources and dependency artifacts without affecting the checkout or another run
- **AND** offline preparation accepts a new or empty destination and rejects an occupied one without overwriting files
- **AND** the dedicated scaling control can vary the unrelated graph while preserving the scenario and expected findings

#### Scenario: Change a shared property

- **WHEN** the declared type changes on disk while consumers remain unchanged
- **THEN** the built CLI and real editor agree on saved findings including rule, severity, message and range
- **AND** hover and definition refer to the current declaration
- **AND** a timed workload reuses the change and correctness checks and excludes fixture preparation

#### Scenario: Distinguish application-local and shared dependencies

- **WHEN** a local declaration changes in one application
- **THEN** its affected consumers match fresh analysis and an independent application receives no additional checks
- **WHEN** a shared component API changes in a separate run
- **THEN** both applications using it receive current findings and a verified independent project receives no additional checks

#### Scenario: Replace files while a request is pending

- **WHEN** a burst replaces the declaration during a pending editor request
- **THEN** the pending result cannot publish stale information, duplicate notifications for settled input cause no additional revision and the independent application receives no extra checks
- **AND** controlled waiting and execution are reported separately
