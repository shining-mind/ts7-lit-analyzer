## ADDED Requirements

### Requirement: Bounded ordered semantic collection

The engine SHALL collect independent discovery inputs, class members and method parameters in bounded groups within one snapshot. It SHALL preserve checker order for visible members, parameters and their issues, including when display types are deferred.

#### Scenario: Mixed members resolve in different orders

- **WHEN** a class has inherited fields, hidden members and methods with multiple parameters
- **THEN** the declaration and semantic entries retain the same visible member order
- **AND** parameter flags, issues and available type references correspond to their original inputs

#### Scenario: A checker operation fails

- **WHEN** multiple operations in a group fail
- **THEN** the collector waits for all started operations in that group and reports the first failure in input order
- **AND** no later group is started

#### Scenario: Discovery completes out of order

- **WHEN** independent files, exports and registrations resolve in different orders
- **THEN** component order, canonical declarations, provenance and diagnostics match ordered traversal
- **AND** lazy scope and enrichment retain their existing completeness boundaries

#### Scenario: A registration changes in a lazy session

- **WHEN** an overlay renames a registered tag, shifts a later registration or changes its target
- **THEN** the ordered index matches a fresh scan including cross-file registrations, JSDoc precedence and evidence ranges
- **AND** the previous view stays unchanged and affected enrichment is invalidated

#### Scenario: Concurrent registrations share a checker type

- **WHEN** separate members share a native type in one group
- **THEN** read, write and signature origins retain their own references and successor eligibility

#### Scenario: A group outlives cancellation or replacement

- **WHEN** a caller cancels an operation before publication or a new snapshot replaces an active reader
- **THEN** started work drains against its captured snapshot and cannot publish stale results
- **AND** a later live operation can retry
