# Spec Delta

## ADDED Requirements

### Requirement: Navigation evidence in registry views

The registry SHALL preserve canonical declaration and identifier spans together on public lookup results. An alias or inherited lookup SHALL retain the declaring symbol's evidence from the same view. The registry MUST NOT reconstruct missing spans from display names, documentation or source searches.

#### Scenario: An alias is inherited and then overridden

- **WHEN** a base field supplies an effective attribute alias and the derived component inherits the field
- **THEN** the attribute mapping and property lookup identify the same base member with identical file, full range and identifier span
- **WHEN** a successor overrides the member or removes the alias
- **THEN** lookup follows the effective override or returns no mapping and cannot retain the previous member's location for the changed target

#### Scenario: Enrichment and stale evidence

- **WHEN** an indexed class gains member evidence through lazy enrichment
- **THEN** class, field and method lookups on the adopted generation agree with fresh eager discovery, including the actual declaring base
- **AND** a cancelled or rejected successor cannot replace the committed spans or combine a new full range with an earlier selection

#### Scenario: Documentation without a declaration

- **WHEN** an attribute, event or slot is documented without a corresponding named declaration
- **THEN** its documentation remains available with its verified source ranges and no fabricated semantic member reference

#### Scenario: Equal names across owners and kinds

- **WHEN** a derived component documents an inherited event again or uses the same name for multiple kinds of API
- **THEN** the registry preserves enough source evidence to distinguish each kind and nearest declaring owner, including multiple tags on one owner
