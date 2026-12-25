## ADDED Requirements

### Requirement: Generic class evidence

Discovery SHALL identify collected TypeScript classes that declare type parameters with optional framework-neutral evidence on the component record. The evidence MUST come from the authoritative class declaration and MUST NOT specialize the declaration, its CEM or its opaque member references for a tag.

#### Scenario: Generic declaration and concrete subclass

- **WHEN** eager collection or lazy enrichment resolves a source or declaration-backed generic class and a non-generic subclass with a fixed base argument
- **THEN** only the generic class carries the type parameter marker, including when every parameter has a default
- **AND** reading or writing a member by declaration, member and role preserves reference identity regardless of which tags were analyzed

#### Scenario: Generic evidence after a class edit

- **WHEN** a class gains or loses its type parameters in a later snapshot
- **THEN** its collected evidence agrees with fresh discovery and no checker object or instantiated type escapes in the record

### Requirement: Registered local class ownership

Eager discovery SHALL retain named, module-level TypeScript component classes with verified registration evidence in the selected graph even when they have no export. Both modes MUST limit tag-map registrations to the checker's global map and preserve publication, deduplication, registration scope and current declaration identity. Local registration alone MUST NOT confer consumer export provenance or cause collection of unrelated classes.

#### Scenario: An unexported owner competes with a tag map

- **WHEN** a module registers a local generic class and the global tag map names a different owner, or a local concrete class competes with an exported generic owner for the same tag
- **THEN** both eager and lazy views retain the actual registration evidence and do not silently substitute the competing owner
- **AND** a local concrete subclass with a fixed base argument remains eligible without a tag map

#### Scenario: A module declares a lookalike tag map

- **WHEN** a module registers a list and augments the global `HTMLElementTagNameMap` for it, but a module-local interface of the same name maps the tag to another class
- **THEN** only the global map contributes a registration and the other class stays absent unless it has independent registration evidence
- **AND** adding and removing a genuine second definition introduces and clears the conflict in agreement with fresh discovery

#### Scenario: Candidate filtering and changed registrations

- **WHEN** a registered local class is collected with and without candidate filtering, then a later snapshot exports it, removes the export or removes the registration
- **THEN** discovery matches fresh collection without duplicate records, spurious export provenance or stale membership
- **AND** ignored declarations, unregistered helpers and files outside the selected graph do not enter the result

### Requirement: Public setter parameters on generic classes

Discovery SHALL use the checker type of a public setter parameter independent of the receiver. It MUST NOT use the getter as write evidence or specialize a setter by hand.

#### Scenario: Asymmetric setter on a generic class

- **WHEN** a generic class in source or a declaration file has a getter returning `number` and a public setter taking `string | number`
- **THEN** eager and lazy reads retain `number` and writes use `string | number` even without a tag map
- **AND** a private or protected setter does not grant write access even if a public getter is present

#### Scenario: Unavailable setter substitution

- **WHEN** the checker returns a setter parameter containing an open class parameter or receiver-dependent `this` type, including `T | null`, `T[]` or `this["payload"]`
- **THEN** the setter write is unavailable even when the tag map specializes the class
- **AND** an independently established inherited setter keeps its own write type
