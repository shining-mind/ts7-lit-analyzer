# Spec Delta

## ADDED Requirements

### Requirement: Resident discovery across editor reconciliations

The host SHALL retain eligible discovery state for the same resident workspace, connection and canonical project across open, edit, save and close. It SHALL reconcile the complete tracked set on each existing trigger. Only current open project inputs may receive template results. Reusable discovery data MUST NOT authorize stale diagnostics or provider responses.

#### Scenario: Open and revisit a second consumer

- **WHEN** a resident project has A open, B opens in the same project, B closes and later reopens while A remains open
- **THEN** the host uses the same registry lifetime and preserves verified unaffected component records across those transitions
- **AND** closing B immediately clears its diagnostics and excludes it from template checks while its declarations may still contribute through the current program
- **AND** reopening B uses its new document lifetime and current text even when the version number repeats

#### Scenario: Save or discard an unsaved change

- **WHEN** a changed contributing file is saved or closed without saving while a dependent consumer remains open
- **THEN** the host verifies the server's saved or restored state before publishing the consumer, including after a deferred edit under `onSave`
- **AND** no superseded result can restore the old overlay, diagnostic or hover type

#### Scenario: Residency or association ends

- **WHEN** the last tracked input leaves a project, its runtime is evicted, a file changes canonical project or the server reconnects
- **THEN** the host never transfers records, pending publications or references to a different owner, even if native identifiers repeat
- **AND** a replacement owner starts from current canonical evidence within the configured residency limit

### Requirement: Synchronization before server discovery

The host and core SHALL verify required open consumer text on the same canonical program used for discovery before expensive collection. They SHALL check known contributing sources as early as their membership permits and complete contributor validation before committing a successor. Existing bounded retries, cancellation and full publication checks SHALL remain in force.

#### Scenario: A required consumer lags behind the editor

- **WHEN** the first candidate has an older consumer text and the next candidate matches
- **THEN** the host releases the first candidate without graph construction, registration indexing or template checks and admits only the matching candidate
- **AND** persistent lag reports unavailability without serving stale results or writing document changes to the server

#### Scenario: A contributor is identified during preparation

- **WHEN** the consumer matches but discovery identifies a tracked contributor whose required text is missing or stale, including a referenced source
- **THEN** the candidate cannot commit and its diagnostics and coverage cannot publish
- **AND** a tracked file proven unrelated to the selected program need not be present in that program

#### Scenario: An edit overtakes a synchronized refresh

- **WHEN** a newer document revision arrives after synchronization but before editor publication
- **THEN** the host rejects publication for the superseded run, keeps accepted coverage history intact and withholds stale features until a current result is accepted
