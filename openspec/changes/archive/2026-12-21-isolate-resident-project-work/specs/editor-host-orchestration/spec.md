## MODIFIED Requirements

### Requirement: Configurable analysis triggers

The editor host SHALL provide `onType` and `onSave` analysis modes, defaulting to `onType`, plus configurable debounce and maximum-wait intervals for type-driven analysis. Both modes SHALL perform initial analysis on open and immediate save/close reconciliation.

#### Scenario: Type-driven analysis

- **WHEN** `onType` is selected and a tracked document changes
- **THEN** its latest state becomes eligible for analysis after the configured debounce using the coalesced serialized scheduler

#### Scenario: Continuous typing reaches maximum wait

- **WHEN** changes keep arriving before the trailing debounce expires for the configured maximum-wait interval
- **THEN** the oldest pending change makes the latest coalesced state due for analysis no later than that interval instead of restarting the wait indefinitely

#### Scenario: Maximum wait expires during an earlier run

- **WHEN** maximum wait expires while an earlier mutation of the same session has not settled
- **THEN** one due run retains the latest coalesced state and starts after the earlier run settles without concurrent mutations of that session or a promise of fixed completion latency

#### Scenario: Save-driven changes are deferred

- **WHEN** `onSave` is selected and a tracked document changes without being saved
- **THEN** the host updates only desired document state, marks the accepted view stale, and does not schedule analysis or mutate session overlays for that change

#### Scenario: Save-driven analysis

- **WHEN** a document is saved in either mode
- **THEN** its saved state is reconciled immediately, its unsaved overlay is removed, and any obsolete type-driven work is superseded

#### Scenario: Close in either mode

- **WHEN** a tracked document is closed in either mode
- **THEN** its overlay is removed immediately and subsequent publication for the closed document is rejected

### Requirement: Coalesced serialized scheduling

In `onType` mode, the editor host SHALL debounce and coalesce document changes per project while bounding postponement with maximum wait. In both modes it SHALL serialize mutations and feature enrichment for each registry and immediately reconcile save/close. Session creation or completion for a superseded workspace state SHALL NOT become current.

#### Scenario: Rapid consecutive changes

- **WHEN** several document versions arrive while type-driven work is pending or in flight
- **THEN** earlier work is logically cancelled or superseded and a following run applies only the latest coalesced state

#### Scenario: Save during debounce

- **WHEN** a document is saved while its project has pending scheduled work
- **THEN** pending timers are flushed or replaced so the saved state is applied without reintroducing its unsaved overlay

#### Scenario: Superseded session creation

- **WHEN** asynchronous session creation finishes after its project state has been superseded or disposed
- **THEN** the host disposes that session rather than publishing it as current

### Requirement: Edits after analysis becomes due

Once pending `onType` work becomes due, the host SHALL preserve one eligible run for that project until execution starts or a lifecycle or trigger change supersedes it. Further edits SHALL update its inputs without imposing another timer delay. Session mutations SHALL remain serialized within each registry.

#### Scenario: An edit arrives after maximum wait expires

- **WHEN** an earlier operation holds the queue through the maximum wait and one or more edits arrive after expiry but before release
- **THEN** the next eligible turn starts exactly one successor using the latest inputs without waiting for another debounce or maximum wait
- **AND** releasing the queue without the extra edits gives the same single start with the corresponding latest inputs

#### Scenario: The project changes during admission

- **WHEN** a newer edit supersedes an asynchronous project lookup for a due run before analysis starts and the document remains in the same resident project
- **THEN** the host admits the latest inputs without another timer delay and discards obsolete lookup results

#### Scenario: Save or close supersedes queued typing

- **WHEN** a tracked document is saved or closed while a type-driven run is waiting or already due
- **THEN** immediate reconciliation uses the current saved or remaining document state and superseded typing causes no second analysis
- **AND** a closed document receives no publication

#### Scenario: Switching to save-driven analysis with an unsaved edit

- **WHEN** the user switches to `onSave` while an unsaved edit is waiting or already due
- **THEN** releasing the queue or expiring an old timer cannot analyze that edit or expose stale results
- **AND** the next eligible open, save or close reconciles the latest state

#### Scenario: Project ownership ends

- **WHEN** the project is evicted or disposed while analysis is due
- **THEN** its old work cannot recreate a session, publish results or consume a later project's pending edits

## ADDED Requirements

### Requirement: Independent resident work while requests drain

The server-backed host SHALL allow up to two distinct resident runtime owners to perform analysis or interactive work concurrently per coordinator. Same-owner work MUST remain ordered until underlying operations settle. Exclusive residency and teardown operations MUST preserve the configured limit on live and creating sessions.

#### Scenario: An editor cancels a hover after the native result

- **WHEN** delivery of an A hover is held, the caller cancels and an independent B has a current result
- **THEN** the cancelled caller receives no hover, B can complete a current hover and a scheduled check before A is released, and late delivery cannot publish
- **AND** a following A request waits for the underlying operation to settle, including any enrichment, while additional work respects the concurrency bound

#### Scenario: An owner leaves during a request

- **WHEN** eviction, closure, disposal, disconnect or restart occurs during pending work
- **THEN** within a coordinator the owner retains its slot and leases until settlement and disposal, outstanding work cannot publish stale results and a replacement uses only its own state
- **AND** an eligible replacement can start after release even after a failed task

#### Scenario: Reopening, saturation and replacement

- **WHEN** the last A tab closes at capacity one and reopens with the same project key and version
- **THEN** its new session waits for the former owner to drain and release within that coordinator
- **AND** a replacement connection has independent capacity and can start while its predecessor drains after a disconnect, including forced client closure on a dead pipe

#### Scenario: The overlap bound is reached

- **WHEN** A and B hold both execution slots with A2 and C queued and B fails
- **THEN** C can start while A2 remains behind A, and the failure cannot poison later work
