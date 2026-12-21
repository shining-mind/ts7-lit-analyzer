## ADDED Requirements

### Requirement: Mapping owner for binding presentation

Discovery SHALL retain the canonical declaring class of effective reactive configurations separately from the owner of the TypeScript field.

#### Scenario: An in-program compiled decorator follows a class

- **WHEN** a supported decorator call following a subclass configures a Boolean alias on an inherited field
- **THEN** the effective mapping identifies the subclass and the field still identifies the base
- **AND** supplementary JS mappings retain their verified declaration-backed owner

#### Scenario: The subclass and its base have the same class name

- **WHEN** a subclass extends an aliased import with the same original name from another module
- **THEN** its inherited members retain their distinct origin and a merged local interface alone does not establish inheritance
