# Spec Delta

## ADDED Requirements

### Requirement: Edits after analysis becomes due

Once pending `onType` work becomes due, the host SHALL preserve one eligible run for that project until execution starts or a lifecycle or trigger change supersedes it. Further edits SHALL update its inputs without imposing another timer delay. Session mutations SHALL remain serialized.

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

### Requirement: Live analysis interval changes

Changes limited to `analysis.debounceMs` or `analysis.maxWaitMs` SHALL preserve accepted results, in-flight work and existing timer deadlines. Each newly armed timer SHALL use the latest configured value for its interval.

#### Scenario: Intervals change with no pending edits

- **WHEN** either or both intervals change with current results in two resident projects
- **THEN** both projects retain their diagnostics and provider availability without reopening projects or scheduling analysis

#### Scenario: Intervals change during a burst of edits

- **WHEN** the intervals change before either timer expires
- **THEN** without another edit the original deadlines still apply
- **AND** another edit before expiry uses the new debounce while preserving the original maximum-wait deadline
- **AND** a fresh burst after the run starts uses both new intervals

#### Scenario: Intervals change after expiry or during analysis

- **WHEN** only the intervals change while a run is due or executing
- **THEN** the host neither postpones nor duplicates a due run and allows an otherwise current execution to publish

### Requirement: Provider requests during pending analysis

A current, eligible hover, completion or definition request under `onType` SHALL bring its project's pending analysis forward once before reading the result. Provider cancellation MUST NOT delay or duplicate shared analysis. Providers MUST NOT bypass deferred `onSave` work or return stale results.

#### Scenario: Several requests share a pending edit

- **WHEN** eligible requests for the same current revision arrive during debounce or while the run is already due
- **THEN** one analysis becomes or remains due and each live request can use only a current accepted result

#### Scenario: A request arrives cancelled or stale

- **WHEN** a request is already cancelled or targets an outdated version on arrival
- **THEN** it returns no result and leaves pending deadlines unchanged

#### Scenario: A request is cancelled after bringing analysis forward

- **WHEN** a live request brings analysis forward and is subsequently cancelled
- **THEN** it returns no result and the shared run remains due or continues for the current inputs

#### Scenario: Providers respect deferred edits

- **WHEN** an unsaved change is deferred under `onSave` and a provider is requested
- **THEN** the request returns no stale result and triggers no analysis, even if a previous type-driven run had become due
