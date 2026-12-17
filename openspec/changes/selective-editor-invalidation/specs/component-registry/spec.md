# Spec Delta

## ADDED Requirements

### Requirement: Evidence of server project inputs

A server-backed registry SHALL supply host-neutral evidence of possible contributors tied to its committed canonical project and snapshot. Evidence SHALL distinguish verified exclusion from uncertainty and cover program membership beyond the selected consumers, including declarations, global inputs, registration sources and referenced projects. It MUST NOT expose native handles or use project identity alone to establish independence.

#### Scenario: An input lies outside the selected consumers

- **WHEN** a caller checks the influence of a file in a referenced project, a shared root, a declaration or a registration outside the consumer's import chain
- **THEN** a possible contributor cannot be classified as independent solely because it is unselected, has no tab, has another default project or lacks a direct import
- **AND** an existing source in a disjoint configured program can be excluded when the available evidence proves it cannot contribute

#### Scenario: Evidence follows the committed program

- **WHEN** preparation changes the program's membership, configuration or references
- **THEN** new evidence becomes current with the corresponding committed view and a rejected candidate exposes no replacement evidence
- **AND** evidence from another lease owner, a superseded snapshot or a disposed project cannot justify exclusion in the current one

### Requirement: External source synchronization on server refresh

The core SHALL check host-supplied external input expectations on the same canonical program used for discovery and queries. A mismatch or missing required proof SHALL prevent successor commit and remain distinguishable from connection failure. The server SHALL retain ownership of its buffers.

#### Scenario: A changed dependency reaches the server late

- **WHEN** an external input has new text but the first candidate still has its old text despite matching consumer versions
- **THEN** the candidate is released without publication and the previous committed state is unchanged
- **AND** a later matching candidate can commit using the complete current set of tracked and external expectations

#### Scenario: A former contributor is removed

- **WHEN** the caller reports deletion of a contributing source and an older candidate still includes the deleted source
- **THEN** the candidate cannot satisfy the deletion expectation
- **AND** a synchronized candidate can reflect its verified absence or a newly resolved replacement without requiring the deleted source to remain a member

#### Scenario: Membership changes legitimately

- **WHEN** a configuration change removes a former input or resolution moves to a different source
- **THEN** the current configuration, membership and resolution determine which sources must match
- **AND** the absence of an unrelated file does not prevent acceptance and an unexplained missing required contributor cannot pass validation
