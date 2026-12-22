## ADDED Requirements

### Requirement: One component entry for both evidence sources

The registry SHALL accept CEM and discovery evidence into the same component entries and lookups. Each entry SHALL identify its current contributors at component level and preserve the specific origins, scope and eligibility of its facts. A provisional identity MUST NOT imply a project, registration, declaration, range or semantic reference. The snapshot view SHALL continue to expose only actual discovery records.

#### Scenario: A manifest class resolves to a canonical declaration

- **WHEN** a provisional class identified by a package instance and module is uniquely associated with a discovered declaration in the current project
- **THEN** its provisional identity and aliases resolve to one entry for the declaration resolved by TS7, without duplicate tag or member choices
- **AND** presentation, declaration and tag lookups resolve to that declaration while each operation sees only eligible facts
- **AND** a registration-only discovery record cannot replace the entry's unexamined member documentation or turn it into collected semantics

#### Scenario: Components in different projects or package instances share a name

- **WHEN** equal tag and class names occur in separate package copies, projects, registration scopes or pending document lifetimes
- **THEN** their facts stay isolated, and two competing class declarations for the same tag in one lookup supply no preliminary answer
- **AND** canonical discovery can establish a winner without borrowing documentation from the other class declaration or masking an actual discovery conflict

#### Scenario: Presentation facts are retained without semantic authority

- **WHEN** an entry retains independent CEM facts alongside discovery evidence
- **THEN** its origins distinguish mixed evidence from a sole source, including a manifest fact validated by discovery
- **AND** preliminary fields, events, slots and CSS metadata cannot change semantic member lookup, optional metadata coverage, rule inputs, registration order, issue lists, observed importers or checker references
- **AND** a deployment without preload obtains the same canonical view and checks

### Requirement: Atomic component replacement with scoped completeness

The registry SHALL replace the component entry atomically. Discovery SHALL displace CEM facts only after completing a decision for the same declaring class, element's component class and analyzed scope. Absence requires an explicit negative or exhaustive enumeration. Unexamined or uncertain facts SHALL retain their evidence, subject to eligibility checks. Invalid inputs SHALL revoke dependent evidence.

#### Scenario: Only part of a component was fully analyzed

- **WHEN** a component has a completed rename of `variant` from `appearance` to `variant-name`, a disabled mapping on `pending`, an independent manifest alias on `tone` and an unresolved converter
- **THEN** the successor replaces both directions of the renamed mapping, omits the disabled mapping and preserves the independently applicable alias, its provenance and the unresolved conversion
- **AND** an unrelated component and retained views keep their data, regardless of arrival or query order

#### Scenario: Only an authoritative domain can prove an omission

- **WHEN** the current declaration and all relevant inherited public fields are exhaustively established for the component class, excluding a previously documented field
- **THEN** that field and dependent field claims are displaced without suppressing a separately supported standalone attribute
- **AND** a partial enumeration, unresolved base, registration-only result or successful batch by itself cannot justify that removal

#### Scenario: Optional metadata has no closed inventory

- **WHEN** event, slot or CSS extraction completes with no documentation or only a subset of documented names
- **THEN** the entry retains applicable independent CEM documentation for the other names
- **AND** verified evidence for the same name and kind wins once, with the declaration that supplies it, and the canonical coverage still describes discovery's own extraction

#### Scenario: An unresolved override is repaired

- **WHEN** a nearer uncertain write can replace an inherited CEM mapping
- **THEN** the mapping remains recorded but unavailable as an effective binding, with no guessed default
- **AND** resolving the write to an explicit negative removes the displaced mapping, while removing the override allows currently applicable inherited evidence to return after revalidation

#### Scenario: A registration changes or disappears

- **WHEN** a synchronized successor conclusively replaces or removes the final supported registration for a component class in its analyzed scope, with no independent applicable registration
- **THEN** the old tag and dependent lookup cannot be resurrected by a late CEM load
- **AND** losing an import route revokes only its contribution, preserving another live route and a different component from the same package
- **AND** incomplete registration evidence or a miss in a smaller lazy scope cannot establish project-wide deletion

#### Scenario: Discovery and documentation complete concurrently

- **WHEN** enrichment, a metadata replacement or a scope refresh commits while another read or preparation is pending
- **THEN** readers see an entire old or new record, including provenance, names, decision scope and indexes, with no mixed generations
- **AND** stale, failed or pre-commit cancelled operations cannot publish and a late cancellation cannot undo committed discovery
- **AND** presentation-only changes invalidate earlier documentation answers without manufacturing a semantic generation or authorizing old semantic handles
