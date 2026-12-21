## ADDED Requirements

### Requirement: Component-first binding suggestions

VS Code SHALL preserve the core binding priority with explicit completion sort keys for equally matching suggestions without changing label, insertion, modifier, replacement range, kind or documentation.

#### Scenario: Request binding names after a modifier

- **WHEN** the user requests event, property, ordinary attribute or boolean attribute names in a Lit opening tag
- **THEN** editor sort keys put own names before inherited names and existing platform choices last, including after a bare event modifier
- **AND** typing a specific prefix can still select a platform name and accepting an item preserves surrounding text
