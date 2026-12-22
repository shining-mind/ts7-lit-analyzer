## ADDED Requirements

### Requirement: Local manifest evidence before discovery finishes

Discovery SHALL support obtaining manifest documentation before registration indexing and enrichment. The read SHALL use explicit local package and import inputs from the validated consumer program and SHALL require no template context. Each fact SHALL identify its package instance, manifest revision, module and relevant class declarations. The read MUST NOT confer semantic authority or alter ordinary discovery collection.

#### Scenario: Direct and barrel imports reach the same component

- **WHEN** a local package advertises a supported manifest and the selected subpath names a documented module directly or through explicit same-package manifest exports
- **THEN** both paths identify the same class, its documented tag and its unambiguous inherited names with their own origins
- **AND** an unregistered base supplies documentation without becoming a tag and an unrelated sibling module gains no visibility from the package name alone

#### Scenario: The manifest describes an incomplete graph

- **WHEN** exports, definitions, superclass or inherited references are missing, ambiguous, cyclic, outside the package or exceed traversal limits
- **THEN** the affected path cannot guess which class supplies a fact or import another package through manifest text
- **AND** independent public names and documentation survive, while a field alone implies no attribute, converter, registration or checker type

#### Scenario: An event identifies its declaring ancestor

- **WHEN** a manifest copies an event with an explicit inherited reference
- **THEN** the event keeps that reference only if it resolves to an unambiguous class in the same-package superclass chain
- **AND** an unrelated, missing or ambiguous declaration contributes no inherited event

#### Scenario: Early manifest reads respect package and artifact boundaries

- **WHEN** a requested manifest is missing, denied, malformed, unsupported, remote, a non-file or escapes its package through a path or link
- **THEN** no rejected input supplies documentation or authorizes executing package code
- **AND** independent supported manifests remain eligible, including files above the supplemental byte limits, without consuming the implementation byte budget

#### Scenario: A workspace package and an installed copy have the same name

- **WHEN** the installed copy lacks a manifest and another workspace directory advertises one at the same package name and version
- **THEN** the installed copy receives no evidence from that directory
- **AND** a permitted workspace link to the actual selected root can use that root's manifest while preserving the original consumer path

### Requirement: Evidence for completed discovery decisions

Discovery SHALL distinguish a settled fact, an explicit negative and a proven exhaustive set from uncertainty and work outside the analyzed scope. Each decision SHALL identify the class selected for the element, the class that declares the member or configures the binding, the capability, the applicable key or set, the dependencies and the origin. Completing extraction, indexing or a request MUST NOT by itself establish absence or erase independent evidence.

#### Scenario: Lazy registration precedes member analysis

- **WHEN** a registration is indexed before semantic enrichment
- **THEN** discovery identifies only its registration evidence and leaves uncollected member and metadata decisions open
- **AND** an empty indexed member list cannot prove that a documented property is absent

#### Scenario: One final mapping coexists with incomplete coverage

- **WHEN** current installed JavaScript proves a rename for one field and disablement for a second, while another field's implementation is opaque
- **THEN** the first two decisions are final for those fields only, even when overall attribute coverage is incomplete
- **AND** the independently validated manifest alias on the third remains eligible under existing recovery rules without establishing conversion
- **AND** a mapping accepted from the manifest retains that origin even when published by discovery

#### Scenario: Uncertainty changes which evidence can be used

- **WHEN** a nearer unresolved write could override a base alias, competing declaring or configuring classes cannot be distinguished or the required base cannot be resolved
- **THEN** affected decisions remain unresolved and unsafe inherited or conflicting names are withheld
- **AND** independent final decisions survive and uncertainty cannot become either an explicit disablement or an exhaustive member set

#### Scenario: The canonical project resolves a different route

- **WHEN** an import resolves through a different export condition, package instance, project reference or re-export than a provisional route
- **THEN** the actual consumer resolution and the declaring import's own mode determine which class declarations and base-class import paths apply
- **AND** matching tag, class name, version, file stem or declaration map alone cannot transfer documentation to the resolved class declaration
- **AND** membership, observed importers, index coverage, implementation verification and checker work retain their ordinary scope
