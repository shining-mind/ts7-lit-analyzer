# package-testing Specification

## Purpose

Defines the initial smoke tests and independent test commands for the analyzer and CLI packages.

## Requirements

### Requirement: Analyzer package smoke tests

The analyzer tests SHALL import the package through its public exports, verify `analyzerPackageVersion` is `0.0.0`, and typecheck usage of `AnalyzerConfig`, `SourceRange`, `AnalyzerDiagnostic`, `AnalyzerCodeFix`, and `AnalyzerCodeFixAction`.

#### Scenario: Analyzer contract is consumable

- **WHEN** the analyzer package tests run after a build
- **THEN** the public import, version, and TypeScript contract checks pass

### Requirement: CLI package smoke tests

The CLI tests SHALL import the package through its public exports and run its bin with `--version`, verifying no runtime module exports, exit code 0, empty stderr, and `ts7-lit-analyzer 0.0.0` on stdout. They SHALL also exercise the built executable on project inputs independently of the legacy fixture installation.

#### Scenario: CLI interfaces are consumable

- **WHEN** the CLI package tests run after a build
- **THEN** the public module and executable checks pass

#### Scenario: Default invocation analyzes files

- **WHEN** the built executable runs with no arguments in a configured fixture with an incompatible binding outside `src`
- **THEN** it analyzes the current directory and reports the binding error with exit 1

### Requirement: Standalone CLI diagnostics

The packaging suite SHALL install the actual packed CLI and its production dependency graph in a clean standalone consumer. The installed command SHALL run from the consumer directory without workspace resolution, a pre-generated manifest or an independently installed legacy analyzer.

#### Scenario: Check installed artifacts

- **WHEN** the installed command runs with `--version` and then with a valid numeric binding in the standalone project
- **THEN** the version check succeeds and the analysis reports zero problems with exit 0 and empty stderr

#### Scenario: Execute real analysis outside the workspace

- **WHEN** the same installed command checks a string assigned to the numeric `count` property
- **THEN** it exits 1 with empty stderr and reports `no-incompatible-type-binding` at the exact `count` range from the consumer file

### Requirement: Independent test commands

Each package SHALL provide a `test:smoke` command that builds its public artifacts before running smoke tests. Root `test` SHALL run smoke/build before parallel independent suites.

#### Scenario: Run one package suite

- **WHEN** a contributor runs `pnpm --filter <package> test:smoke`
- **THEN** current artifacts are built and only that package's smoke tests run

#### Scenario: Validate production output

- **WHEN** typechecking and building complete
- **THEN** tests are typechecked and no test files appear in `dist/`

#### Scenario: Run standard workspace tests

- **WHEN** a contributor runs root `pnpm test`
- **THEN** smoke/build completes before baseline, packaging, and VS Code e2e suites run in parallel

#### Scenario: Run a named suite

- **WHEN** a contributor runs `test:smoke`, `test:baseline`, `test:packaging`, or `test:e2e`
- **THEN** only the selected suite and its required prerequisites run; no empty `test:unit` command is required
