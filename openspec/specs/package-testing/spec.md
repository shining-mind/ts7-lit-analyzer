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

### Requirement: Reproducible editor integration

The project SHALL provide a local real Extension Development Host suite with pinned VS Code, native-preview and TypeScript `7.1.0-beta`. It SHALL verify the running combination and actual API pipe, using isolated user data and extension directories. A missing prerequisite, incompatible runtime or unproven synchronization MUST yield an explicit failed verification and a reproducible blocker.

#### Scenario: Explicit SDK selection

- **WHEN** the suite launches with native-preview bundling a different TypeScript version
- **THEN** it selects the pinned package in the isolated profile and asserts the exact active SDK version on initialization and after restart
- **AND** a test with an older selected SDK verifies rejection and recovery independently of the pinned success case

#### Scenario: End-to-end editor behavior

- **WHEN** the named editor suite runs with the pinned combination
- **THEN** it exercises the real Problems collection, property completion, hover, definition, cross-document unsaved edits, synchronization lag, cancellation, stale responses and server restart
- **AND** standalone LSP probes, spawned sessions, mock providers or a disabled native-preview extension cannot satisfy these checks

### Requirement: Cross-package diagnostic parity

The repository SHALL own the comparison between the built CLI and the real VS Code Problems collection in a root `tests/` integration test. The extension package and its test suites MUST work without building, importing or executing the analyzer CLI or reading its output.

#### Scenario: Compare a single saved binding

- **WHEN** the root parity test runs both products against the same saved `src/incompatible-type-binding.ts` in the same configured project
- **THEN** it checks that the CLI exits with status 1 and both products report exactly one error for the same file, UTF-16 range, severity, rule ID and message
- **AND** it accounts for one-based CLI coordinates and zero-based VS Code positions
- **AND** the root editor suite includes this comparison

#### Scenario: Test the extension independently

- **WHEN** the provider or installed VSIX tests run with the extension prerequisites and no analyzer CLI build
- **THEN** they verify the expected diagnostic directly from Problems

### Requirement: Runtime-complete VSIX

The packaged desktop extension SHALL bundle its production JavaScript dependencies, including the pinned TS7 client, into one entry with only `vscode` and Node built-ins external. It SHALL preserve required license notices, declare the external native-preview extension dependency and omit the native compiler. Verification SHALL install the built VSIX into an isolated profile outside the repository and exercise the installed entry point without access to workspace package resolution.

#### Scenario: Installed artifact performs analysis

- **WHEN** the packaged extension runs with its declared external prerequisite and the selected SDK in an independent fixture
- **THEN** Problems contains exactly one `no-incompatible-type-binding` error on `count` at (5, 3)–(5, 8) with the expected message
- **AND** completion, hover and definition are available and correcting the binding clears the error
- **AND** the installation contains no external links back to the checkout and needs no development build or post-install package manager

#### Scenario: Broken deployment

- **WHEN** a runtime npm import remains external, a required license is missing, or the VSIX omits the native-preview dependency declaration
- **THEN** packaging verification fails even if the development-host tests passed

### Requirement: Reproducible registration and reference evidence

The root parity suite SHALL verify saved bindings without a manifest across both hosts. It SHALL distinguish logical cancellation from native cancellation.

#### Scenario: Independent registration forms

- **WHEN** a numeric count property is registered only by a Lit decorator, a direct global definition or an HTMLElementTagNameMap entry
- **THEN** each case has a distinct tag and reports the same single invalid binding in the real CLI and Problems with a valid numeric control
- **AND** matching file, UTF-16 range, severity, rule and message are checked against expectations

#### Scenario: Referenced source changes

- **WHEN** an app consumes a component from a referenced project
- **THEN** both hosts verify the saved binding and the editor observes the unsaved type change and revert
- **AND** cancelled and stale work cannot publish an obsolete result and subsequent queries succeed

### Requirement: Reproducible local host measurements

The local runner SHALL offer opt-in CLI and VS Code scenarios that validate results and measure user-visible work separately from instrumented observations. Reports SHALL distinguish workload, process ownership and unsupported metrics.

#### Scenario: Same CLI selection with different project scope

- **WHEN** the same file is selected in minimal and full legacy configurations
- **THEN** report fresh process time through exit and check the same expected diagnostic and status with each configuration
- **AND** report instrumented work separately for each configuration

#### Scenario: Real editor latency

- **WHEN** the pinned editor benchmark runs in isolated profiles
- **THEN** distinguish startup, first correct Problems, warm hover, definition, completion and edit to fresh results
- **AND** reject missing prerequisites or incorrect responses

#### Scenario: Comparable evidence

- **WHEN** a benchmark finishes
- **THEN** expose raw samples, environment, medians, MAD and repeated-operation p95 in machine-readable output
- **AND** report measured memory, request and payload counters with scope and label unavailable observations explicitly
- **AND** never attribute shared process memory to one project or whole-session counters to individual commands
