## ADDED Requirements

### Requirement: Component binding completion priority

Core SHALL order applicable event, property, attribute and boolean attribute names by component origin. Own declarations precede inherited declarations, followed by platform names. Each group SHALL be alphabetical and contain only currently eligible items.

#### Scenario: An opening tag mixes inherited and local APIs

- **WHEN** a component declares an event, writable field and Boolean alias, and its base declares alphabetically earlier alternatives
- **THEN** each applicable binding list places local names first, inherited names next and any standard DOM choices last
- **AND** aliases follow their binding evidence and documented or dispatched events retain their origins even when the base shares a file with the component

#### Scenario: A component redeclares a name

- **WHEN** a component event is also available on a base or the platform
- **THEN** the most specific applicable entry appears once with its component details
- **AND** assigned bindings remain excluded, native-only names keep alphabetical order, and tag, slot and literal completions are unchanged

#### Scenario: An alias is configured on a different class from its field

- **WHEN** a subclass supplies a new Boolean alias for an inherited property
- **THEN** the ordinary and Boolean alias rank as local, but the field stays inherited in both complete and completeProperties
- **AND** an inherited binding on a locally redeclared field keeps its inherited priority when the effective mapping still comes from the base

#### Scenario: Evidence occurs at multiple depths

- **WHEN** an event dispatched locally has inherited documentation and a DOM namesake
- **THEN** the single component event takes local priority without changing its documentation or definition
