## MODIFIED Requirements

### Requirement: Optional manifest evidence by fact

Discovery SHALL use supported local Custom Elements Manifests to supplement explicit public metadata. It SHALL validate the manifest's applicability to the resolved dependency and keep provenance for each accepted fact. Omissions MUST NOT disprove independent facts or establish complete coverage.

#### Scenario: A declaration-only install includes an explicit mapping

- **WHEN** a supported package manifest maps `appearance` to a uniquely resolved declared `variant` and resolution proves there is no installed implementation or contrary evidence
- **THEN** discovery exposes the mapping with manifest provenance and leaves unspecified conversion unknown
- **AND** linked documentation remains available without an issue for the absence of JS alone
- **AND** neither manifest type text nor an unmatched member creates a TypeScript member or type

#### Scenario: An installed implementation cannot verify a CEM-only alias

- **WHEN** the same manifest and declaration are paired with unsupported decorator output, opaque or malformed JS, a denied read or an exhausted resource budget
- **THEN** discovery accepts the independently validated unique `appearance` binding with manifest provenance, leaves unsupported conversion unknown and reports remaining gaps in coverage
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

#### Scenario: Explicit names are independently applicable

- **WHEN** installed JS proves one rename and a state or disabled field but cannot establish a third binding on an inherited field
- **THEN** only the verified rename and the unique applicable manifest mapping for the third field survive, with their respective origins
- **AND** ambiguous owners, invalid manifests, mismatched package instances, competing names and unsupported guesses from a bare property provide no binding
- **AND** module paths and local inherited references must identify the installed module within that package, so an unmatched source path cannot authorize a fact or discard a valid sibling

#### Scenario: A base is imported through a public package subpath

- **WHEN** the installed derived declaration extends a class imported from another package through an exports subpath, even if the application imports only the derived package
- **THEN** discovery follows the TS7 resolution edge of that declaration and the corresponding installed package conditions to the runtime and manifest of the selected base
- **AND** missing or stale manifest superclass references cannot redirect this edge, and another installed copy cannot supply the facts
- **AND** recovery respects local path, access, size, cycle and depth limits even if JavaScript cannot be read

#### Scenario: An override has unresolved options

- **WHEN** an opaque helper on the declaring base leaves its CEM alias usable but a nearer class has a proven configuration write whose unresolved options can replace that mapping
- **THEN** the inherited alias and guessed default are withheld with incomplete coverage, preserving independent fields and the canonical property type

#### Scenario: An unresolved same-owner option provides no verified name

- **WHEN** the declaring class itself has an unresolved option or opaque property map and the validated manifest identifies its own field
- **THEN** the name is usable without promising unsupported conversion, subject to nearer overrides and independent conflicts

#### Scenario: Different paths to the same declaring base

- **WHEN** one barrel cannot establish the base runtime but another entry proves it, or different module conditions share a declaration
- **THEN** import order cannot suppress a verified binding, and each declaring import uses its own TS7 resolution mode
- **AND** a package-local inherited reference cannot cross into another package even if the package is installed in a nested directory
