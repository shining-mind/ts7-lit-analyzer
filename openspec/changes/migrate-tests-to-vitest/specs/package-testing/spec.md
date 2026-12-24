## MODIFIED Requirements

### Requirement: Independent test commands

Each package SHALL provide a `test` command and only the applicable functional categories. The root SHALL expose exactly four named test commands, `test:unit`, `test:integration`, `test:e2e` and `test:perf`. Root `test` SHALL prepare artifacts and each required frozen fixture once and run the project's functional suites including the real editor, offline consumer, VSIX and saved-input CLI and editor agreement. The workspace SHALL keep performance measurements and historical comparisons independently selectable.

#### Scenario: Run one package suite

- **WHEN** a contributor runs `pnpm --filter <package> test`
- **THEN** current artifacts are built and only that package's tests run

#### Scenario: Run a package independently

- **WHEN** a contributor runs `pnpm test` from a package directory
- **THEN** the package prepares its inputs and selects all its functional tests using local configuration
- **AND** other packages may be built as dependencies but their tests do not run

#### Scenario: Run package suites across the workspace

- **WHEN** the workspace runs a named functional suite shared by packages
- **THEN** pnpm invokes matching package scripts one package at a time in dependency order
- **AND** each package controls its own worker pool and test discovery
- **AND** workspace tests run separately without rediscovering package tests

#### Scenario: Validate production output

- **WHEN** typechecking and building complete
- **THEN** TypeScript tests and helpers are typechecked and no test files appear in `dist/`
- **AND** missing production entries fail public and installed checks even if sources exist

#### Scenario: Run standard workspace tests

- **WHEN** a contributor runs root `pnpm test`
- **THEN** unit, integration and end-to-end checks run against prepared artifacts without running the legacy analyzer or benchmarks
- **AND** after one build and one reference setup, pnpm starts two independent queues
- **AND** one queue runs the extension package followed by CLI and editor comparisons, with at most one editor scenario active
- **AND** the other runs workspace unit, integration and offline installation checks followed by the other packages serially in dependency order
- **AND** every selected suite runs once and the command waits for both queues, failing if either fails

#### Scenario: Stop a desktop driver

- **WHEN** a desktop driver stalls during launch, a check or teardown, or its test is cancelled
- **THEN** the owning test fails within a bounded deadline and stops the driver and its editor and language server descendants before releasing the temporary profile
- **AND** valid sequential SDK and reload phases can use their full individual budgets without exhausting the enclosing test deadline

#### Scenario: Run a named suite

- **WHEN** a contributor runs `test:unit`, `test:integration`, `test:e2e` or `test:perf`
- **THEN** only the selected suite and its prerequisites run

#### Scenario: Run a performance comparison

- **WHEN** a contributor compares two compatible revisions
- **THEN** the same source trial and fixture run in both builds against each revision's own analyzer and discovery artifacts
- **AND** setup stays outside the measured intervals and the reported operations, sample counts and independent work counters are preserved

#### Scenario: Run product end-to-end checks

- **WHEN** a contributor runs root `pnpm test:e2e` or the full functional suite
- **THEN** each package that declares `test:e2e` selects and runs its own scenarios once against prepared artifacts
- **AND** the workspace verifies offline installation and CLI and editor agreement once

#### Scenario: Focus on one product

- **WHEN** a contributor runs `pnpm --filter <product> test:e2e`
- **THEN** the selected package prepares its prerequisites and runs its end-to-end scenarios independently
- **AND** selecting the CLI requires no desktop

#### Scenario: Run without a desktop

- **WHEN** a contributor runs the documented desktop-independent checks
- **THEN** unit, desktop-independent integration, CLI and offline consumer tests run without starting VS Code
- **AND** newly added tests in the supported locations are discovered or reported as unassigned

#### Scenario: Exercise extension integration

- **WHEN** a contributor runs the extension integration suite
- **THEN** Vitest discovers and runs the selected TypeScript tests inside one real Extension Development Host with the editor API
- **AND** an empty selection, failed test or unhandled error fails the command

#### Scenario: Select desktop end-to-end checks

- **WHEN** a contributor selects extension E2E tests through Vitest
- **THEN** the selected drivers exercise the real editor without compiling test sources ahead of time
- **AND** each scenario preserves its required initial workspace, profile, SDK and activation state

## ADDED Requirements

### Requirement: Historical comparison boundary

The project SHALL keep pinned legacy CLI comparisons and upstream cases in a manual historical workflow and retain independent TS7 assertions in normal tests.

#### Scenario: Reproduce historical evidence

- **WHEN** a contributor runs the historical suite
- **THEN** legacy comparisons and upstream results are reported separately and unexpected mismatches fail
- **AND** intentional divergence skips identify a reason and decision and have a corresponding project-owned regression

## RENAMED Requirements

- FROM: `### Requirement: Analyzer package smoke tests`
- TO: `### Requirement: Analyzer package contract tests`
- FROM: `### Requirement: CLI package smoke tests`
- TO: `### Requirement: CLI package contract tests`
