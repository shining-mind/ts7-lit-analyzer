## MODIFIED Requirements

### Requirement: Provenance of recovered metadata

The registry SHALL distinguish verified, explicitly disabled, unresolved and absent facts independently for each affected binding. It SHALL retain serializable evidence of the owner and origin through eager collection and lazy enrichment while preserving canonical checker references and declaration ranges.

#### Scenario: An installed implementation contradicts a stale manifest

- **WHEN** a manifest still exposes an alias and a verified current configuration renames the attribute, disables it or marks the field as state
- **THEN** only the current effective mapping, if any, is available
- **AND** the inherited alias and a guessed default cannot reappear through manifest enrichment

#### Scenario: Documented aliases follow the current effective mapping

- **WHEN** a JS-only rebuild changes the alias of `variant` from its documented `appearance` to `variant-name` while the declaration remains byte-identical
- **THEN** eager and lazily enriched views resolve only `variant-name` to the canonical field, whether the old or the new name is requested first
- **AND** the declaration description and JSDoc ranges remain accessible as documentation without reactivating the old binding
- **AND** state or explicit disabling removes both names for that field while a separate standalone documented attribute survives

#### Scenario: Supplementary names preserve their exact lookup keys

- **WHEN** either supported default configuration for `readOnly` is confirmed by supplementary JS
- **THEN** both eager and lazily enriched views resolve `readonly` exactly once and only `readOnly` for property access
- **AND** a verified explicit `isReadOnly` alias resolves under that spelling alone
- **AND** a field with no mapping evidence resolves under none of these attribute names

#### Scenario: More than one owner can supply a name

- **WHEN** unrelated members compete for the same effective alias without a unique winner, or a nearer unresolved override could replace an inherited mapping
- **THEN** the affected resolution remains incomplete in every collection order
- **AND** unrelated mappings and current property types remain available

### Requirement: Artifact-sensitive registry views

The registry SHALL account for supplemental inputs and lookup misses separately from program membership. It SHALL publish new evidence atomically with the dependent records and invalidate obsolete results even if declaration contents and TS7 identity have not changed.

#### Scenario: Only the alias changes in the build output

- **WHEN** a rebuilt runtime changes `appearance` to `variant-name` while the declaration is byte-identical
- **THEN** the successor exposes only the new alias and agrees with fresh discovery on the same inputs
- **AND** a reader holding the preceding view retains its original facts until release

#### Scenario: A previously missing file appears or disappears

- **WHEN** a relevant manifest or runtime module appears, disappears or is redirected by package resolution
- **THEN** the next current view reflects the available evidence, including fallback to independent facts
- **AND** a cancelled update cannot publish a mixture of old and new facts

#### Scenario: A previously unverifiable runtime becomes readable

- **WHEN** a previously denied or unsupported module is replaced with readable supported JS while its declaration and manifest stay unchanged
- **THEN** the successor replaces the affected fallback or unresolved evidence with the verified mapping or explicit negative and clears only the resolved gap
- **AND** current results agree with fresh discovery in either lookup order without reviving an obsolete alias

#### Scenario: A manifest describes only part of the component

- **WHEN** the installed implementation is absent and the manifest is partial, missing, empty or malformed
- **THEN** explicit unambiguous names and documentation survive but the remaining attribute coverage is incomplete
- **AND** standalone manifest attributes provide names and prose without a property, semantic type or property navigation target
- **AND** conflicting manifest and field-linked documentation aliases without a verified winner are both withheld in either lookup order

#### Scenario: A selected base dependency changes independently

- **WHEN** only the selected base's JS changes from opaque to a verified rename or explicit negative and back, or only its manifest changes or disappears
- **THEN** lazy and eager readers in either lookup order agree with fresh discovery on names, origins, declaring targets and remaining coverage
- **AND** importing the same base directly is unnecessary and an independently imported second copy cannot replace the selected evidence
