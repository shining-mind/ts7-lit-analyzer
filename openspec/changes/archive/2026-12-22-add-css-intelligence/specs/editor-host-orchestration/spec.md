## ADDED Requirements

### Requirement: Configured project for standalone stylesheets

Standalone CSS and SCSS tabs SHALL request component metadata only upon evidence of a static custom-element receiver. The host SHALL use the compatible Native Preview connection and a configured project inside the tab's workspace folder. It MUST NOT create a config, spawn a compiler, open a hidden source tab or admit the stylesheet to a TypeScript program.

#### Scenario: A window opens only stylesheets

- **WHEN** a CSS or SCSS tab names an explicit `x-card` receiver and an existing ancestor `tsconfig.json` is available inside its workspace folder
- **THEN** the host requests the nearest such configured project from Native Preview even if no TypeScript tab is open
- **AND** the project's normal registration index makes unopened source-backed component declarations discoverable
- **AND** only components demanded by an explicit receiver are enriched for this stylesheet operation

#### Scenario: No demand or no project

- **WHEN** a stylesheet has no supported explicit custom-element receiver, no matching configuration or no compatible Native Preview connection
- **THEN** it starts no TypeScript project for stylesheets and returns no undocumented-part verdict
- **AND** its ordinary language providers remain available

#### Scenario: Multiple stylesheets or configurations

- **WHEN** tabs demand metadata from two configurations, including equal tag names in different roots
- **THEN** each uses its own canonical project and multiple tabs using one configuration share one registry lifetime
- **AND** TypeScript and JavaScript documents still use their native default projects independently of stylesheet associations

#### Scenario: Metadata changes or the last tab closes

- **WHEN** contributing project input changes, a connection is replaced, a stylesheet changes version or its tab closes
- **THEN** the previous context cannot publish a completion or diagnostics and eligible open tabs are reconciled
- **AND** the last tab's release closes the stylesheet's Native Preview project claim without releasing any TypeScript editor's claim

#### Scenario: An open TypeScript project is deferred

- **WHEN** an unsaved metadata edit is deferred under `onSave`
- **THEN** stylesheet requests cannot open another project to bypass the deferral
- **AND** a save allows the new part names to become available

## MODIFIED Requirements

### Requirement: Minimum active TypeScript version

The extension SHALL verify the active server SDK before opening an analysis connection and after every initialization. The minimum supported TypeScript version SHALL be `7.1.0-beta` using semantic version precedence including prereleases. A sufficient version MUST also provide a compatible API and server connection. The extension MUST NOT change user settings or silently use a spawned fallback.

#### Scenario: Active SDK is too old

- **WHEN** native-preview selects `7.0.2` or `7.1.0-alpha` even though a newer package is installed in the workspace
- **THEN** the extension starts no analysis connection, clears obsolete results and explains the detected version, minimum version and how to select a compatible SDK

#### Scenario: Minimum and later releases

- **WHEN** the selected SDK reports `7.1.0-beta`, `7.1.0` or a newer release
- **THEN** it passes the minimum check without an exact-version restriction
- **AND** the extension verifies a default project for an open TypeScript or JavaScript file before reporting template analysis readiness
- **AND** a missing, failed or superseded lookup releases the candidate without making template analysis available

#### Scenario: Missing or incompatible provider

- **WHEN** native-preview cannot initialize, the SDK version is missing or malformed, or the selected client and server cannot communicate
- **THEN** analysis remains unavailable with an actionable dependency or compatibility diagnostic and no stale findings
- **AND** a later compatible initialization enables recovery without editing the user's settings

#### Scenario: Standalone stylesheet project demand

- **WHEN** no TypeScript editor is available and an eligible stylesheet selects a configured project
- **THEN** the connection verifies the SDK and the canonical configured project before publishing stylesheet analysis
- **AND** it makes no template analysis ready until a native default project has been verified for a TypeScript or JavaScript editor
