# Spec Delta

## ADDED Requirements

### Requirement: Ordered multi-file template analysis

The core template session SHALL expose `analyzeFiles` for one ordered selection in a single spawned or server-backed project. It SHALL preserve the single-file API and return immutable per-file results in caller order. Only admitted project sources may contribute template results.

#### Scenario: Mixed files and repeated inputs

- **WHEN** a caller requests B, A, B and C, where B and A share a component and C contains no Lit template
- **THEN** the four result positions correspond to B, A, B and C, with one analysis of B and no cross-file mixing of equal source offsets
- **AND** C retains any applicable declaration diagnostics and has empty template collections
- **AND** diagnostics, issues, suppression, HTML and CSS documents and UTF-16 ranges agree with single-file analysis on the same final view

#### Scenario: Empty and single-file calls

- **WHEN** a live caller passes an empty selection
- **THEN** the operation returns an empty list without acquiring a new scope or changing the last published result
- **WHEN** the caller requests a single file through either entry point
- **THEN** both entry points give equivalent results under the same options and project state

#### Scenario: An ineligible file follows a valid consumer

- **WHEN** a dependency or non-member is selected alongside an eligible file, or a request exceeds the admitted server scope
- **THEN** the entire request is rejected before template extraction with no partial scope or template publication
- **AND** a subsequent request for the eligible consumer alone can use public metadata from dependencies and unselected project files without analyzing their templates

### Requirement: One final generation for a bounded batch

The core SHALL bound active file work independently of the selection size and determine the combined lazy component requirements before running rules. Every file SHALL be checked against the same current project, context, snapshot and final generation. A later input MUST NOT invalidate a sibling through internal enrichment or cause an earlier verdict to be relabelled.

#### Scenario: Four consumers require disjoint components

- **WHEN** A, B, C and D each require a different initially unenriched component in one project
- **THEN** all four requirements are satisfied before the first rule pass and each file receives exactly one pass on the same final generation
- **AND** the same guarantee holds through the public session on a Native Preview project in a real Extension Development Host

#### Scenario: The final group introduces a new component

- **WHEN** more inputs than the active file limit refer to a shared component and the last group introduces a distinct component
- **THEN** both preparation and checking respect the limit, shared requirements are deduplicated across groups and unrelated components remain unenriched
- **AND** earlier groups need no second rule pass, even when files finish out of order

#### Scenario: Repeated analysis after an edit

- **WHEN** a caller repeats a batch and then requests the current inputs after one binding changes
- **THEN** each call matches single-file checks on its own final view, including unchanged siblings and files with no findings
- **AND** the edited result reflects the current checker and earlier immutable results keep their original generation

### Requirement: Atomic template batch publication

A successful batch SHALL publish its template results together after final validation. Cancellation, failure or supersession before publication MUST prevent the entire batch from publishing results or pending cache entries. Outstanding reads SHALL retain their original snapshot until settled.

#### Scenario: Successful publication and edit projection

- **WHEN** a batch succeeds with A followed by B
- **THEN** `current()` returns B's result and `projectEdits` accepts otherwise valid projections for either file using its own current document
- **AND** a document from B cannot be projected using A's result

#### Scenario: Another operation overtakes the batch

- **WHEN** an external enrichment replaces the generation on the same snapshot or an update replaces the snapshot during preparation or checking
- **THEN** the batch rejects without adopting the unrelated view, replacing the last template result or publishing any prepared documents
- **AND** a later live request can succeed and stale results remain ineligible for features or edits

#### Scenario: Cancellation or failure with siblings in flight

- **WHEN** one file finishes, another is waiting on the checker and the operation is cancelled or a sibling fails
- **THEN** no partial result becomes observable, no further groups start and disposal waits for outstanding native reads
- **AND** an already cancelled request dispatches no work, including for an empty selection
