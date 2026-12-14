## ADDED Requirements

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
