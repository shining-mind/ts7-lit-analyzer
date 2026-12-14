## ADDED Requirements

### Requirement: Embedded discovery on a server-owned project

Embedded discovery SHALL support a final project program supplied by its context owner from a synchronized language-server snapshot. It SHALL preserve the project's membership, references and source evidence. It MUST NOT launch another compiler, write to the server's document state or require an editor dependency. The existing self-managed and spawned embedded paths SHALL retain their behavior.

#### Scenario: Discovery and template analysis see the same program

- **WHEN** a scoped consumer uses an unsaved referenced component and an imported declaration from a dependency
- **THEN** discovery exposes available public members and provenance from the supplied project and all semantic references resolve against the same final program used for expression checks
- **AND** no dependency template becomes an analysis input solely because its API was discovered

#### Scenario: Required graph evidence is unavailable

- **WHEN** discovery needs additional roots or a referenced program that the owner cannot supply consistently within the selected server project
- **THEN** it reports incomplete evidence or fails preparation without publishing a substitute program or a partially rebuilt view
- **AND** neither the user's server project nor another resident session is mutated

#### Scenario: A synchronized successor changes membership

- **WHEN** a consumer removes the last import of a dependency or a referenced member changes in a later server snapshot
- **THEN** the successor reflects the current graph and changed public metadata without retaining artificial roots or consulting stale checker handles

#### Scenario: Owner releases a server snapshot

- **WHEN** an embedded discovery session detaches while a snapshot is leased by a pending operation
- **THEN** discovery stops new work and releases its own resources once, leaving the owner responsible for draining readers and releasing the snapshot
