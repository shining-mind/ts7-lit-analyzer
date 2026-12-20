## MODIFIED Requirements

### Requirement: Editor presentation of recovered dependency facts

VS Code SHALL present only confirmed component bindings, preserve the original spelling, and distinguish a property type from an unverified attribute conversion. It SHALL retain the existing declaration or named-document target when supported. A supplementary implementation MUST NOT replace canonical declaration evidence.

#### Scenario: An inherited alias resolves through a barrel

- **WHEN** a consumer uses `appearance` on a re-exported subclass and a verified mapping identifies `Base.variant`
- **THEN** completion offers the unassigned alias once and hover identifies the attribute and available documentation
- **AND** if only the property type is known, hover identifies it as property information without claiming a proven conversion
- **AND** in the absence of a verified navigation map, F12 selects the declaring identifier in the base declaration and preserves the full target range

#### Scenario: Only explicit attribute documentation survives

- **WHEN** an exact named `@attr` supplies the name and description without a proven member
- **THEN** the ordinary name, documentation and exact named JSDoc target remain available
- **AND** the editor invents neither a field link nor a checker type

#### Scenario: A declaration-only property remains usable

- **WHEN** no artifact establishes the corresponding HTML name
- **THEN** property hover and navigation remain available without a same-name attribute fallback
- **AND** a present declaration map alone does not grant an HTML binding

#### Scenario: An installed rename overrides retained documentation

- **WHEN** a rebuilt dependency exposes `variant-name` for `Base.variant` while the field still documents `appearance` and neither name has an independent match
- **THEN** unassigned completion offers only `variant-name` for that field, its hover uses the current spelling with the declaration description and F12 selects `variant` in the verified mapped base source or falls back to the canonical base declaration
- **AND** the stale name has no component hover, completion or F12 link even when queried first
- **AND** with complete coverage and the unknown-attribute rule enabled, Problems identifies only the stale name for otherwise valid uses

#### Scenario: The same CEM alias has different runtime evidence

- **WHEN** a CEM-only alias `appearance` identifies the public field `variant` and no implementation resolves
- **THEN** the ordinary name, available description and canonical field definition are usable without promising an unknown conversion
- **AND** a resolved but unreadable or unsupported implementation retains these attribute features and reports remaining gaps while property hover and navigation remain available
- **AND** a verified contradictory alias displaces `appearance` and receives the confirmed features instead
- **AND** an independently verified name remains usable when only its converter is unknown, without conversion-dependent suggestions
