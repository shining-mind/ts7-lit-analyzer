## ADDED Requirements

### Requirement: One component entry for both evidence sources

The registry SHALL accept CEM and discovery evidence into the same component entries and lookups. Presentation entries SHALL distinguish manifest, discovery and mixed contributions. Joining documentation to discovery SHALL require evidence for the same class and package instance. A provisional identity MUST NOT imply a project, registration, declaration, range or semantic reference. The snapshot view SHALL continue to expose only actual discovery records.

#### Scenario: A manifest class resolves to a canonical declaration

- **WHEN** a provisional class identified by a package instance and module is uniquely associated with a discovered declaration in the current project
- **THEN** presentation uses one entry with the discovery record and eligible documentation, without duplicate tag or member choices
- **AND** declaration and semantic lookups keep using the discovery record
- **AND** a registration-only discovery record cannot replace the entry's unexamined member documentation or turn it into collected semantics

#### Scenario: Components in different projects or package instances share a name

- **WHEN** equal tag and class names occur in separate package copies, projects, registration scopes or pending document lifetimes
- **THEN** their facts stay isolated, and two competing class declarations for the same tag in one lookup supply no preliminary answer
- **AND** canonical discovery can establish a winner without borrowing documentation from the other class declaration or masking an actual discovery conflict

#### Scenario: Presentation facts are retained without semantic authority

- **WHEN** an entry retains independent CEM facts alongside discovery evidence
- **THEN** its origins distinguish mixed evidence from a sole source, and the canonical view keeps its original discovery record
- **AND** preliminary fields, events, slots and CSS metadata cannot change semantic member lookup, optional metadata coverage, rule inputs, registration order, issue lists, observed importers or checker references
- **AND** a deployment without preload obtains the same canonical view and checks

### Requirement: Component presentation with scoped completeness

The registry SHALL derive a presentation entry from the current discovery view and applicable CEM evidence. Verified bindings SHALL displace conflicting CEM aliases for the affected fields. Field omission requires an exhaustive field set. Independent documentation remains eligible under the current identity and revision checks.

#### Scenario: Only part of a component was fully analyzed

- **WHEN** a component has a verified rename of `variant` from `appearance` to `variant-name`, a disabled mapping on `pending` and independently applicable documentation on `tone`
- **THEN** the entry withholds the replaced and disabled aliases and retains the independent documentation
- **AND** an unresolved conversion still grants no conversion-dependent choice

#### Scenario: Only an authoritative domain can prove an omission

- **WHEN** discovery proves the exhaustive field set for a supported component declaration and the set excludes a previously documented field
- **THEN** that field and dependent field claims are displaced without suppressing a separately supported standalone attribute
- **AND** a partial enumeration, unresolved base, registration-only result or successful batch by itself cannot justify that removal

#### Scenario: An empty event collection leaves documented events eligible

- **WHEN** event extraction returns no documentation or only a subset of documented names
- **THEN** the entry retains applicable CEM events for the verified component or declaring ancestor, subject to the active unknown-event check
- **AND** verified evidence for the same name and kind wins once, with the declaration that supplies it, and the canonical coverage still describes discovery's own extraction
