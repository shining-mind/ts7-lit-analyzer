## ADDED Requirements

### Requirement: Project-scoped rule updates

The editor SHALL keep the active rule profile and template results consistent with the accepted TS7 project. Reading or validating configuration MUST NOT become per-keystroke or per-feature work.

#### Scenario: A parent changes during analysis

- **WHEN** a root or inherited configuration switches the profile for two open files during a pending analysis, even though the plugin name is unchanged
- **THEN** only the latest verified profile may supply current results for those consumers and no finding from the obsolete policy survives the accepted publication
- **AND** another project's profile and accepted answers remain independent, including across default-project changes and reconnection

#### Scenario: Unchanged configuration during ordinary edits

- **WHEN** the active project and configuration remain continuously observed while a user edits a method or a template and requests completion, hover and definition
- **THEN** profile selection adds no configuration file reads, parsing, discovery traversal or repeated rule sessions
- **AND** the existing onSave deferral, cancellation, ownership checks and debug work accounting remain in force

#### Scenario: An exported configuration is redirected

- **WHEN** two package subpaths supply different JSONC profiles with the same plugin name and their export targets are swapped or restored without changing the set of program configurations
- **THEN** each saved change takes effect after synchronization with the owning TS7 project
- **AND** relevant package manifests and missing nearer candidates are observed as resolution inputs and only configurations belonging to the current program can supply profile values
- **AND** unprovable resolution falls back to defaults with feedback instead of retaining the previous policy
- **AND** unsaved JSON edits alone need no editor overlay

#### Scenario: The server keeps an old plugin object

- **WHEN** a saved configuration belonging to this program differs from its cached copy only in the analyzer entry and the current TS7 SDK independently confirms the saved JSONC
- **THEN** the editor can use the saved rule profile without modifying any server buffer or opening another compiler program
- **AND** a different non-analyzer plugin, inheritance edge, compiler option or source selection still requires a synchronized program
- **AND** a mismatch with the SDK, a malformed JSONC document or an unrelated file cannot supply replacement configuration evidence

#### Scenario: The policy changes before an interrupted publication

- **WHEN** the server commits the new program, runs checks under the new policy and publication is cancelled, rejected or partial
- **THEN** the new policy has not established a baseline for sibling reuse or warning deduplication
- **AND** the next successful publication checks all open consumers that lack current findings, including an unchanged sibling after a local edit or save

#### Scenario: An observed path changes during setup or through a link

- **WHEN** a root, inherited config, manifest or previously missing resolution candidate changes after the first read and before its watch takes over
- **THEN** the host rejects that candidate and cannot accept a profile from the stale read
- **AND** later saves, replacement or removal reported by physical path or directory link revalidate the corresponding config names used by TS7
- **AND** requests issued in parallel under a single program lease finish before it is released even when one read fails

#### Scenario: An old program survives a gap in observation

- **WHEN** a new observation starts while the project service still exposes an inherited configuration that is no longer readable or present
- **THEN** the old program text alone cannot establish the saved profile and a later synchronized configuration can recover
- **AND** changing between an inherited and an explicit analyzer entry can use SDK-confirmed settings only when the effective entries of all other plugins, including those masked by the local array, are unchanged
