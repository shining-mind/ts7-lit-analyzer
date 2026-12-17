# Spec Delta

## ADDED Requirements

### Requirement: Selective reconciliation across residents

The host SHALL account for the complete tracked input set in every resident project. A change SHALL invalidate only results that may depend on it. The host MUST preserve current results and skip analysis for demonstrably unaffected documents. It SHALL treat uncertain influence as possible dependence, including through program membership, references, registrations, ambient declarations and configuration.

#### Scenario: An independent project receives an edit

- **WHEN** independent projects A and B have current results and B receives a burst of unsaved edits under `onType`
- **THEN** B runs once for the latest input after the coalescing deadline and A receives zero additional analysis starts and zero additional template checks
- **AND** opening, saving or closing B without another change affecting A does not withdraw or recheck A

#### Scenario: A separate project has pending or running work

- **WHEN** A has a pending deadline, a due run or an in-flight check and an independent B changes
- **THEN** A keeps its deadline or execution, including maximum wait and provider promotion, and can publish once if its own inputs remain current
- **AND** B cannot cancel, postpone or duplicate that work

#### Scenario: Deferral is limited to affected results

- **WHEN** an unsaved edit in B is deferred under `onSave`
- **THEN** no analysis starts for the edit and providers cannot promote work for B or a dependent A
- **AND** an independent resident remains usable and a provider there cannot release B's deferral
- **AND** the next eligible tracked open, save or close reconciles the complete latest state, including all deferred contributors

#### Scenario: Contributors cross project boundaries

- **WHEN** a tracked file contributes to A and B through a project reference, shared membership, a registration in another root or a global declaration, even if its default project is different
- **THEN** each affected resident loses stale results and refreshes on its eligible trigger with all current tracked inputs, including other unsaved changes
- **AND** an independently verified resident C receives no analysis for that edit

#### Scenario: Configuration or routing changes invalidate the proof

- **WHEN** a configuration, reference, resolution target or default association changes so that a formerly independent file can affect A
- **THEN** the host revalidates ownership and contribution before trusting A again, including when A's own text and version did not change
- **AND** missing or ambiguous evidence cannot be used to skip invalidation

### Requirement: External changes to contributing files

The host SHALL detect changes to contributing files on disk without requiring an open tab, consumer edit, provider request or settings change. It SHALL refresh affected residents against synchronized Native Preview state in either mode, respecting deferred unsaved edits and current editor buffers. Background models alone MUST NOT initiate this work or become analysis roots.

#### Scenario: A contributor changes without a tab

- **WHEN** a contributing source or declaration is edited on disk and no affected unsaved input is deferred
- **THEN** the host withdraws obsolete results and automatically checks the unchanged consumer once the server reflects the change within the synchronization bound
- **AND** duplicate notifications for the same settled change do not cause duplicate accepted analyses and the contributor receives no template results

#### Scenario: A file disappears and returns

- **WHEN** a contributing source is deleted and then recreated or replaced while the consumer remains open
- **THEN** stale declarations are unavailable during the gap and the latest verified state restores current results
- **AND** a late read or notification from the earlier state cannot overwrite the replacement

#### Scenario: A disk event overlaps deferred edits

- **WHEN** a dirty tracked input and an external disk change affect the same consumer under `onSave`
- **THEN** the external event cannot release the deferred edit or overwrite the tracked text
- **AND** the next eligible trigger reconciles both changes, including restored disk text after a discard

#### Scenario: A background model is loaded

- **WHEN** VS Code loads, changes or retains an unrelated text model with no visible tab and no contributing disk change
- **THEN** no analysis root, project activation, refresh or template check is added

### Requirement: Ownership of affected results

The host SHALL validate the current owner, revision, generation and all contributing input lifetimes and changes through final publication and provider return. Superseded success, cancellation, failure or cleanup MUST NOT alter a newer publication, provider availability or accepted coverage history.

#### Scenario: An unchanged consumer outlives two dependency revisions

- **WHEN** a newer dependency revision has been accepted and an older result, request, disk read or error settles with the same consumer version
- **THEN** the newer Problems and provider results remain current and the superseded operation publishes no findings, failure or coverage transition

#### Scenario: Ownership ends and returns

- **WHEN** an affected project is evicted or disconnected while a tracked or disk input changes
- **THEN** background events cannot recreate the evicted runtime and its prior subscriptions and work cannot act on a replacement
- **AND** reactivation verifies the latest tracked and disk contributions before publication even if project identifiers or document versions repeat

#### Scenario: Real host work counts

- **WHEN** the same controlled edit and reversal run in independent and referenced fixtures in an isolated Extension Development Host under each trigger policy
- **THEN** recorded per-project starts, template checks and accepted publications demonstrate zero extra checks for independent consumers and a current refresh for each eligible dependent change
- **AND** the fixture distinguishes synchronization attempts from template checks and observes a fresh canonical snapshot for an external edit
