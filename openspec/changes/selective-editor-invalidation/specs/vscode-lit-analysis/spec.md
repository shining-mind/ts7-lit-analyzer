# Spec Delta

## ADDED Requirements

### Requirement: Continuity for independent consumers

The extension SHALL preserve current Problems and property features for an independent consumer throughout another project's edits and reconciliation. It MUST NOT transiently clear and later republish identical results to simulate continuity.

#### Scenario: An independent tab is edited under either trigger

- **WHEN** A has an accepted binding error and a known property and the user edits an independent B under `onSave` or `onType`
- **THEN** A's diagnostic keeps its URI, rule, severity, range and message continuously, including while B is dirty or pending
- **AND** hover, completion and definition in A still return current evidence without waiting for B to be saved

### Requirement: Fresh features for unchanged dependent consumers

An unchanged open consumer SHALL reflect the latest verified component declarations and registrations on the eligible trigger. The extension MUST withhold obsolete diagnostics and property results throughout deferral, synchronization lag or failure and restore them when current evidence is accepted.

#### Scenario: A referenced property changes and reverts

- **WHEN** A references B, binds both a string and a number to `count` and B changes its type from `number` to `string` under `onType`
- **THEN** after reconciliation the string error disappears, the numeric binding is diagnosed, hover and completion detail on a separate unfinished binding show `string` and definition targets the current declaration
- **AND** reverting B restores the original string binding error, numeric hover and completion detail without saving or editing A

#### Scenario: Save or discard a deferred contributor

- **WHEN** the same change is made under `onSave` and Native Preview already sees the unsaved type
- **THEN** affected Problems disappear and the extension supplies no obsolete hover, completion or definition before an eligible trigger
- **AND** saving B exposes the changed diagnostics and type in A, while discarding the unsaved change instead restores the original results

#### Scenario: A dependency changes on disk

- **WHEN** the referenced property changes and reverts on disk with only A open
- **THEN** in either trigger mode the same diagnostics, hover and completion detail follow each verified change without interaction with A
- **AND** persistent synchronization mismatch leaves affected features unavailable with an actionable diagnostic until recovery

#### Scenario: Registration and global contributors

- **WHEN** another project root removes the only registration for a tag used without a local import or a global declaration changes a binding type
- **THEN** the consumer loses unsupported property results or reflects the new checker type at the eligible trigger
- **AND** restoring the input restores the original current results without adding an import or reopening the consumer
