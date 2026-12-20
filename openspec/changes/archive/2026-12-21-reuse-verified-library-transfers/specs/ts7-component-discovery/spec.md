## ADDED Requirements

### Requirement: Validation of resident library inputs

Discovery SHALL retain complete library semantics on supplied projects. It MAY arrange reads for reuse through supported client APIs. It MUST NOT infer content equality from paths, metadata flags, project identifiers or the prior existence of a cache entry.

#### Scenario: An unchanged standard library survives a refresh

- **WHEN** B opens after A in the same project and both rely on registrations from an unopened module
- **THEN** the engine allows the client to carry unchanged library inputs across acquisition without preloading all libraries on cold admission
- **AND** it validates both programs, preserves unchanged edges and enriched records and checks each template on the current canonical program

#### Scenario: A library or global input changes

- **WHEN** compiler library settings, library replacement contents at the same path or ambient declarations change
- **THEN** current registration, coverage and queried member semantics agree with fresh discovery even if no input is retained
- **AND** insufficient evidence forces ordinary verification or a safe rebuild

#### Scenario: A refresh loses its owner

- **WHEN** cancellation, supersession, disconnect or failure interrupts preparation
- **THEN** the owner drains pending reads, keeps the previous published view intact while leased and cannot commit stale results
- **AND** a reconnected client starts from its own evidence
