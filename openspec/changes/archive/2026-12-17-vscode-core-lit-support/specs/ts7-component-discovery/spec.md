# Spec Delta

## ADDED Requirements

### Requirement: Identifier evidence for named declarations

Discovery SHALL provide full declaration spans and exact identifier spans for supported named component classes, public fields, accessors and methods. Both spans SHALL use original UTF-16 offsets in the same authoritative source. Missing identifier evidence MUST remain explicit without changing component identity or exposing native nodes.

#### Scenario: Decorators, modifiers and type syntax

- **WHEN** a decorated class includes a decorated optional field, a named accessor and a public async method
- **THEN** each full span includes its own decorators, modifiers and declaration body or terminator as present in syntax
- **AND** each identifier span selects only its declared name, including when a decorator or comment repeats that name

#### Scenario: Authority across modules

- **WHEN** a component is re-exported under an alias or its registration comes from JavaScript paired with a declaration file
- **THEN** the class and member spans point into the canonical declarations and never into the registration string, export alias or supplementary implementation
- **AND** a supported JavaScript-only declaration can supply its own source spans

#### Scenario: Unavailable name and changed offsets

- **WHEN** no single declared identifier can be proven, including an anonymous class with only a registration name
- **THEN** no substitute identifier is derived from the first text match or the declaration start
- **WHEN** a later snapshot shifts a named declaration without changing its identity
- **THEN** eager and lazy collection both return updated spans matching fresh discovery and the prior immutable spans remain unchanged

### Requirement: Source locations for documented HTML APIs

Discovery SHALL retain the exact UTF-16 name and enclosing tag ranges of supported named component JSDoc, with declaring class provenance. It SHALL retain the literal name range of supported instance dispatches separately from checker evidence.

#### Scenario: An optional attribute and a typed event

- **WHEN** a tag contains a balanced type, a bracketed name with a default or a description repeating the name
- **THEN** the selection excludes brackets, defaults, type and description, including after non-BMP text or CRLF
- **AND** changing the base file refreshes inherited positions without mutating earlier snapshots
