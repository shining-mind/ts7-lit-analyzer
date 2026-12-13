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

### Requirement: Runtime-complete VSIX

The packaged desktop extension SHALL include its production dependency closure and declare the external native-preview extension dependency. Verification SHALL install the built VSIX into an isolated profile outside the repository and exercise the installed entry point without access to workspace package resolution.

#### Scenario: Installed artifact performs analysis

- **WHEN** the packaged extension runs with its declared external prerequisite and the selected SDK in an independent fixture
- **THEN** the same CLI-matched error, completion, hover and definition are available and correcting the binding clears the error
- **AND** the installation contains no external links back to the checkout and needs no development build or post-install package manager

#### Scenario: Broken deployment

- **WHEN** the staged production closure lacks an externalized runtime module or the VSIX omits the native-preview dependency declaration
- **THEN** packaging verification fails even if the development-host tests passed
