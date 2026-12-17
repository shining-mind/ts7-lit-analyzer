# Spec Delta

## ADDED Requirements

### Requirement: Transactional refresh of a server-backed registry

The core SHALL support a synchronized successor within one server-backed registry lifetime while preserving independent project opens. It SHALL make the new program context, discovery result and registry view current together after validation. A successful replacement SHALL advance the registry generation. Preparation MUST NOT expose partial state or transfer native handles between programs.

#### Scenario: An existing registry adopts a new program

- **WHEN** a caller refreshes the same live server project with a synchronized program and an updated consumer set
- **THEN** the registry keeps its logical project identity and exposes a newer generation with the successor snapshot and the verified reused records
- **AND** a reader can capture either complete context and view pair, and all checks for a pair use its own final program

#### Scenario: Preparation fails or loses ownership

- **WHEN** a candidate fails validation, is cancelled or is superseded before commit
- **THEN** it cannot update the committed view, generation, scope, member eligibility or current query results
- **AND** its resources are released exactly once and a subsequent live refresh can proceed from the last committed state

#### Scenario: A reader outlives replacement

- **WHEN** an earlier template check is waiting for a native response during replacement
- **THEN** the captured program stays leased until the operation settles and the old check cannot publish a current result
- **AND** retiring the predecessor releases it exactly once without revoking the successor or undoing a committed refresh on late cancellation

#### Scenario: Concurrent refresh and enrichment

- **WHEN** another mutation advances a registry while refresh or enrichment is pending
- **THEN** the operations serialize or reject superseded work without overwriting newer evidence or relabelling an old template result

#### Scenario: Independent opens and connection shutdown

- **WHEN** two independent sessions share a connection, even for the same native project, and one refreshes or closes
- **THEN** each session accepts only its own eligible references and the surviving session remains usable
- **AND** connection shutdown refuses new work, drains or interrupts pending work according to the pipe state and releases owned resources without terminating the server
