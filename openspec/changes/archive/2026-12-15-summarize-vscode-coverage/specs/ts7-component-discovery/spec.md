# Spec Delta

## ADDED Requirements

### Requirement: Structured unresolved module evidence

Discovery SHALL include the module specifier and importer file as structured evidence on each `unresolved-module` issue in eager and lazy results. It SHALL preserve the existing human-readable message, issue order, multiplicity and resolution behavior. It MUST NOT invent evidence for unrelated issues.

#### Scenario: Two missing imports from one file

- **WHEN** a consumer imports `./missing.js` and `virtual:missing` and neither resolves
- **THEN** each issue identifies its own specifier and the same importer without requiring message parsing
- **AND** the same evidence reaches the registry view in both modes

#### Scenario: A successor replaces a missing import

- **WHEN** an overlay changes one missing specifier and later removes that import
- **THEN** each successor reports the current unresolved imports and earlier results retain their original evidence
- **AND** the fallback counter remains independent of the issue evidence and contains no module names
