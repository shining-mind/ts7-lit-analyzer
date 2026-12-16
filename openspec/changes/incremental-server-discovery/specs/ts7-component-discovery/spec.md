# Spec Delta

## ADDED Requirements

### Requirement: Incremental discovery across supplied programs

Within one server project lifetime, lazy discovery SHALL carry verified resolution edges, registration evidence and unaffected records into a synchronized successor. It SHALL preserve the object identity and enrichment of unaffected records. A new snapshot identifier or a change in open consumers alone MUST NOT force full discovery. The supplied program remains authoritative for membership and semantics.

#### Scenario: Another consumer joins the scope

- **WHEN** A uses a button and an input, their records are enriched, and B in the same configured program opens using the button and a table
- **THEN** the button and input keep their record identities and enrichment while the table can be enriched on demand
- **AND** unchanged registration evidence and resolution edges survive without rebuilding the project index or recollecting the two classes
- **AND** a registration in an unopened module remains discoverable without a local import

#### Scenario: Only template content changes

- **WHEN** a later supplied snapshot changes a binding value in A without changing declarations, registrations, resolution inputs or dependency relationships
- **THEN** the new binding is checked against the new program while unrelated enriched records retain identity
- **AND** discovery reuses the unchanged graph edges and registration facts without a full indexing pass

#### Scenario: A base or referenced source changes

- **WHEN** a base class or a referenced project's property changes from number to string while the consumer remains unchanged
- **THEN** dependent records and inherited evidence refresh, independent records are reused and the old view retains its original data
- **AND** the updated result agrees with fresh discovery on equivalent inputs for registrations, provenance, coverage and queried member semantics

#### Scenario: Cross-file registration changes without a class edit

- **WHEN** a separate module adds, moves, redirects or removes a registration for an unchanged class
- **THEN** the successor reflects the current tags, targets and ranges, invalidates the affected evidence and preserves independent records
- **AND** removing the final path to a dependency drops its unreachable records even if a previous scope reached it

### Requirement: Evidence for server discovery reuse

The engine SHALL account for changes outside open files, including changes to membership and resolution. It SHALL invalidate affected evidence even when importer text is unchanged. When the evidence cannot establish safe reuse, discovery MUST rebuild the uncertain portion or perform fresh discovery on the canonical program. If that program cannot support the required analysis, the existing incomplete-evidence and failure rules apply.

#### Scenario: An unchanged importer changes meaning

- **WHEN** an import becomes resolvable, resolves to another declaration or loses an ambient declaration between supplied programs
- **THEN** the resulting edges, issues and component set match fresh discovery, including when both possible targets were already program members

#### Scenario: Insufficient evidence for a fast update

- **WHEN** configuration, reference redirection, global declarations or unavailable source evidence prevent the engine from isolating affected records
- **THEN** it discards unverified reuse and obtains current evidence or reports the gap without substituting a program or modifying the server
- **AND** opening B and the proven template-only edit above still exercise structural reuse on the supported editor fixture

#### Scenario: Reused and changed members once had the same type

- **WHEN** two members initially have the same checker type and only one record survives a supplied-program transition
- **THEN** only explicitly eligible read, write and signature references for the retained record resolve lazily through the new checker
- **AND** no member type is fetched solely to register a successor and stale expressions, invalidated members and foreign references are rejected
