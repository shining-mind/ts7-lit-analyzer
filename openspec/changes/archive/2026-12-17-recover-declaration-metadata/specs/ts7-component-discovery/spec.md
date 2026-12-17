## ADDED Requirements

### Requirement: Declaration-backed dependency evidence

Discovery SHALL supplement missing registration and framework facts for a declaration-backed component without changing the consumer's TypeScript program, starting a resident dependency project, comparing implementation shape or replacing canonical types. It SHALL require a unique package and owner association for each supplemental fact.

#### Scenario: An inherited member comes through a linked export

- **WHEN** a linked package exposes a class through a renamed export and a constructor intersection has one verified declaring base
- **THEN** discovery associates the base's verified attribute alias with its declared member even when the base has no tag
- **AND** an identically named field of another package instance supplies no evidence

#### Scenario: The author edits unbuilt source

- **WHEN** the original file pointed to by a declaration map adds a field or renames an attribute while the installed artifacts stay unchanged
- **THEN** the consumer retains the installed metadata and canonical declarations without importing the authoring file

### Requirement: Optional manifest evidence by fact

Discovery SHALL use supported local Custom Elements Manifests to supplement explicit public metadata. It SHALL validate the manifest's applicability to the resolved dependency and keep provenance for each accepted fact. Omissions MUST NOT disprove independent facts or establish complete coverage.

#### Scenario: A declaration-only install includes an explicit mapping

- **WHEN** a supported package manifest maps `appearance` to a uniquely resolved declared `variant` and resolution proves there is no installed implementation or contrary evidence
- **THEN** discovery exposes the mapping with manifest provenance and leaves unspecified conversion unknown
- **AND** linked documentation remains available without an issue for the absence of JS alone
- **AND** neither manifest type text nor an unmatched member creates a TypeScript member or type

#### Scenario: An installed implementation cannot verify a CEM-only alias

- **WHEN** the same manifest and declaration are paired with unsupported decorator output, opaque or malformed JS, a denied read or an exhausted resource budget
- **THEN** discovery withholds the CEM-only `appearance` mapping and dependent conversion and reports incomplete attribute coverage
- **AND** the property's type, documentation and canonical ranges survive independently
- **AND** an inability to establish whether a runtime candidate exists cannot be treated as proof of absence

#### Scenario: The name is proven independently of conversion

- **WHEN** the implementation verifies `appearance` but the inbound converter cannot be resolved
- **THEN** the mapping remains confirmed with its owner and documentation
- **AND** missing conversion evidence alone does not mark the name unresolved

#### Scenario: A partial or inaccessible manifest

- **WHEN** a manifest omits an accessor alias, is missing at an advertised location, is malformed or has an unsupported schema
- **THEN** independent declarations and confirmed documentation remain available
- **AND** a supported installed implementation can still supply the missing alias

### Requirement: Verified local implementation metadata

Discovery SHALL validate field-linked JSDoc and manifest bindings against current installed configuration. A verified effective mapping SHALL displace contrary bindings for the same field. It SHALL bound local reads by the resolved dependency and owner paths. It MUST NOT execute code, fetch remote resources, follow untrusted path escapes or analyze dependency templates.

#### Scenario: A compiled decorator has a verified origin

- **WHEN** the matching runtime export uses a supported compiled decorator with an aliased Lit import, verified helper, unique prototype receiver and literal field
- **THEN** discovery recovers the effective name and separately records available type, state, reflection and converter options
- **AND** it preserves the declared type even when the Lit conversion option differs

#### Scenario: A JS-only rename displaces field documentation

- **WHEN** the declaration retains `@attr appearance` on `variant` while the verified installed alias changes to `variant-name`
- **THEN** discovery exposes only `variant-name` for that field and keeps the original description and source ranges as documentation
- **AND** a separately documented attribute with no proven field remains available

#### Scenario: Supplemental decorators establish default names

- **WHEN** a package declares `readOnly: boolean` and compiled JS verifies either `@property()` or `@property({attribute: true})`
- **THEN** exactly one attribute `readonly` identifies the original `readOnly` field and its declared boolean type
- **AND** the JS property spelling is never added as a second attribute

#### Scenario: Explicit alias and declaration-only controls

- **WHEN** the verified configuration explicitly sets `attribute: 'isReadOnly'`
- **THEN** only `isReadOnly` is exposed for that field with its exact case
- **AND** the equivalent declaration alone without any mapping evidence supplies neither the explicit alias nor an implicit attribute

#### Scenario: A misleading match cannot establish ownership

- **WHEN** a candidate has a shadowed import, lookalike decorator, unsupported helper, ambiguous mixin class, mismatched export condition or only a matching file stem
- **THEN** discovery withholds the unsupported fact and retains independently proven facts

#### Scenario: A static or runtime declaration supplies a public fact

- **WHEN** a verified implementation contains supported literal static Lit properties, an observed attribute with an eligible accessor or a supported registration
- **THEN** the corresponding framework or registration evidence follows existing precedence and eligibility rules
- **AND** a dispatch outside the consumer program supplies no checker-backed event type

#### Scenario: An artifact cannot be read safely

- **WHEN** an input is remote, escapes the permitted package boundary, violates host trust, cycles or exceeds the supported resource budget
- **THEN** discovery stops that lookup without evaluating dependency code or discarding unrelated results

### Requirement: Isolated checker-backed metadata

Discovery SHALL use its framework strategies in a bounded temporary JS Program. Generic recovery SHALL remain independent of concrete strategies. No implementation types or snapshot handles may enter consumer records.

#### Scenario: An installed module imports named decorators

- **WHEN** a JS source or supported compiled helper uses renamed imports of property and state with no framework declarations in the isolated Program
- **THEN** the Lit strategy checks the exact import module and local checker symbols, recognizes the public mapping and excludes state
- **AND** shadowed or unrelated imports and a shared unknown alias target cannot establish a mapping

#### Scenario: Registration is separate from the class

- **WHEN** a reachable bootstrap module registers an imported class or a declaration-only package supplies a unique CEM tag or definition export
- **THEN** the registration targets the verified canonical declaration without requiring a tag map
- **AND** removal of that evidence removes the registration unless independent evidence survives
