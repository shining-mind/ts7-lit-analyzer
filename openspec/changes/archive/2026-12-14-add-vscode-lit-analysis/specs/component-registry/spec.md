## MODIFIED Requirements

### Requirement: Discovery-backed registry session

A registry session SHALL compose embedded discovery with a core-owned TS7 context without requiring a manifest. Core SHALL own API client creation, native snapshot lifetime, scope and overlay coordination and disposal. Discovery, registry queries and template checks SHALL use one final program and checker per published snapshot. The registry MUST NOT implement a parallel type model.

#### Scenario: Consumer project session

- **WHEN** a session is created for a TypeScript project that imports project and dependency components
- **THEN** collection produces a registry view containing both project and dependency components with their identities

#### Scenario: Overlay update through the session

- **WHEN** the session applies an unsaved source or dependency overlay
- **THEN** the registry receives the successor view and semantic operations use the successor snapshot

#### Scenario: Disposal

- **WHEN** the session is disposed
- **THEN** its owned native resources are released and further session operations are rejected

#### Scenario: Consistent publication after expansion

- **WHEN** a scope change or overlay requires a program rebuild
- **THEN** a reader can capture either the previous context and view or the fully prepared successor pair, never a partial combination
- **AND** simultaneous discovery and core queries use the same client and the checker corresponding to their captured view

#### Scenario: Owner shuts down during native operations

- **WHEN** the client owner closes with an active update and readers of current or evicted snapshots
- **THEN** it refuses new operations immediately, drains pending work, releases discovery and native resources exactly once and closes the shared client last
- **AND** repeated disposal waits for the same cleanup

#### Scenario: Standalone invocation

- **WHEN** the CLI or another existing consumer creates a registry without an editor connection
- **THEN** it retains its independent spawned client, overlay operations and disposal semantics without requiring VS Code

## ADDED Requirements

### Requirement: Server-owned registry connections

Server-backed project sessions MAY share a core-owned client within one connection. Connecting to an existing TS7 API pipe SHALL be independent of VS Code and of the presence of open documents.

#### Scenario: Connect before selecting a project

- **WHEN** a Node.js host supplies a compatible TS7 API pipe without a source path
- **THEN** core returns a connection without selecting a project or acquiring a snapshot
- **AND** the host can request a default project later or dispose the connection without making a query

#### Scenario: Evict one project on a shared connection

- **WHEN** one resident editor registry is disposed while another still reads its project on the same connection
- **THEN** the surviving session continues to analyze with its own references, and the shared client remains usable
- **AND** closing the final connection owner never stops the externally managed server

#### Scenario: Reconnect with repeated identifiers

- **WHEN** a new connection reuses project or snapshot identifiers from a disconnected server
- **THEN** previous references, caches and pending reads cannot provide evidence for the new session
