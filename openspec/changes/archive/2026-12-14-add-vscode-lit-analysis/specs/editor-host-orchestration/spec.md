## MODIFIED Requirements

### Requirement: Per-document project association

The production editor host SHALL obtain each tracked document's default project from the active native-preview session. It SHALL isolate resident lazy registry sessions by workspace, connection and canonical project identity. It MUST NOT select projects by path proximity or spawn a second server for routing. The default-project probe remains independent evidence.

#### Scenario: Several project configurations

- **WHEN** documents belonging to different tsconfig projects are open
- **THEN** each document uses its associated project and resident sessions retain distinct project identities

#### Scenario: Multi-root workspace

- **WHEN** workspace folders contain projects with the same relative configuration path
- **THEN** their documents and sessions remain isolated by workspace folder and canonical project identity

#### Scenario: Document without a configured project

- **WHEN** the server associates a document with an inferred project
- **THEN** the host uses that project's identity without fabricating a config path

#### Scenario: Multiple containing projects and reassociation

- **WHEN** a file belongs to several projects and the server chooses or changes its default project
- **THEN** the selected project supplies analysis even when a different config is closer
- **AND** an obsolete association cannot publish findings or answer a request

#### Scenario: No usable project

- **WHEN** the current server snapshot cannot identify a program for the document
- **THEN** the host reports unavailable analysis and withholds results until association succeeds

### Requirement: Cross-project unsaved updates

On an analysis trigger the editor host SHALL reconcile the complete current set of tracked documents against the shared server state for every resident project. Recreated sessions SHALL use the latest state. The host MUST NOT replay document notifications or overwrite native-preview buffers. Publication SHALL require evidence that the program reflects contributing documents.

#### Scenario: Referenced project document changes

- **WHEN** an unsaved edit in another open document changes the referenced component's `count` type from `number` to `string` under `onType`
- **THEN** the unchanged consumer loses the string assignment error, its numeric assignment becomes invalid and hover shows `string`
- **AND** reverting the edit restores the original diagnostics and type without a save or a mixed-snapshot query

#### Scenario: Evicted consumer catches up

- **WHEN** a project was evicted while relevant overlays changed and is subsequently reactivated
- **THEN** its replacement session reconciles the complete current overlay set before publishing a current view

#### Scenario: The editor is ahead of the pipe

- **WHEN** the server still supplies older text for the consumer or its edited component
- **THEN** the host withholds results, retries synchronization within a bound and reports persistent mismatch as unavailable
- **AND** it publishes only for the latest matching inputs, even if an earlier read finishes later

#### Scenario: Save-driven scheduling with a live server

- **WHEN** an unsaved edit under `onSave` reaches the server before the next host trigger
- **THEN** the host invalidates obsolete results without scheduling analysis for the edit or serving stale features
- **AND** save or close immediately reconciles the latest state, including dependent consumers

## ADDED Requirements

### Requirement: Minimum active TypeScript version

The extension SHALL verify the active server SDK before opening an analysis connection and after every initialization. The minimum supported TypeScript version SHALL be `7.1.0-beta` using semantic version precedence including prereleases. A sufficient version MUST also provide a compatible API and server connection. The extension MUST NOT change user settings or silently use a spawned fallback.

#### Scenario: Active SDK is too old

- **WHEN** native-preview selects `7.0.2` or `7.1.0-alpha` even though a newer package is installed in the workspace
- **THEN** the extension starts no analysis connection, clears obsolete results and explains the detected version, minimum version and how to select a compatible SDK

#### Scenario: Minimum and later releases

- **WHEN** the selected SDK reports `7.1.0-beta`, `7.1.0` or a newer release
- **THEN** it passes the minimum check without an exact-version restriction
- **AND** the extension verifies a default project for an open file before reporting readiness on every connection attempt
- **AND** a missing, failed or superseded lookup releases the candidate without making analysis available

#### Scenario: Missing or incompatible provider

- **WHEN** native-preview cannot initialize, the SDK version is missing or malformed, or the selected client and server cannot communicate
- **THEN** analysis remains unavailable with an actionable dependency or compatibility diagnostic and no stale findings
- **AND** a later compatible initialization enables recovery without editing the user's settings

### Requirement: Recoverable native-preview connection

The host SHALL invalidate connection-scoped state on loss or reinitialization, reject late work and obtain a fresh connection through native-preview. It SHALL preserve the existing trigger, cancellation, residency and logging policies. Cleanup SHALL release only owned resources.

#### Scenario: Server restarts during a request

- **WHEN** a server restarts while diagnostics or a feature request is pending, even with the same SDK and document versions
- **THEN** old results and failures are discarded, projects are reassociated and tracked documents are reconciled on the new connection
- **AND** diagnostics and property features recover without reopening the files or duplicating registrations

#### Scenario: Connection race or shutdown

- **WHEN** an older initialization finishes after a newer one or after deactivation
- **THEN** it releases its resources without becoming active, resurrecting timers or publishing results
- **AND** shutdown awaits owned cleanup without terminating the shared language server
