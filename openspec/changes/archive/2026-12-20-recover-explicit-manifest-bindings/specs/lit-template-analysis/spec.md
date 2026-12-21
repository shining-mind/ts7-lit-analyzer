## MODIFIED Requirements

### Requirement: Independent eligibility of recovered HTML features

Core SHALL use confirmed names independently of conversion and write eligibility. It SHALL preserve supported documentation and definitions when a narrower operation lacks evidence. It MUST NOT infer HTML attributes from same-name properties or use CEM type text as a semantic type.

#### Scenario: An alias is known without a converter

- **WHEN** a recovered ordinary attribute `appearance` maps to the inherited property `variant` with a finite declared type and unknown inbound conversion
- **THEN** name completion offers `appearance` once when unassigned and excludes the guessed ordinary name `variant`
- **AND** definition resolves to the declaring field, while literal choices and a toggle candidate are absent

#### Scenario: A conversion can reproduce the intended value

- **WHEN** String conversion is established for an alias mapped to `'compact' | 'wide'`
- **THEN** ordinary attribute value completion offers exactly those two values in an eligible empty literal
- **AND** a recovered Boolean mapping permits toggle completion only with compatible checker evidence

#### Scenario: An attribute and property have different visibility constraints

- **WHEN** an explicit supported public attribute has a readonly backing field
- **THEN** the ordinary name remains available without authorizing property writes
- **AND** metadata cannot expose private or protected members as public property choices

#### Scenario: A field alone supplies no attribute

- **WHEN** the only evidence for a custom name is a declaration property
- **THEN** eligible property features continue to work
- **AND** core offers no component attribute name, hover, definition or value suggestion through that property alone

#### Scenario: Retained JSDoc cannot reactivate a displaced name

- **WHEN** a field still documents `appearance` but current configuration exposes only `variant-name` and there is no independent match
- **THEN** completion offers only the current alias for that field, its hover retains applicable documentation and its definition selects the declaring field
- **AND** the old name supplies no component hover, value choices or definition, including through named JSDoc fallback
- **AND** explicit documentation for an independent attribute with no field still supplies its name, description and named definition

#### Scenario: An unverifiable CEM mapping cannot authorize an edit

- **WHEN** the manifest cannot establish a unique applicable package, module or owner for the alias and no independent evidence confirms it
- **THEN** core withholds ordinary and toggle candidates, value choices, attribute hover and attribute definition for that alias
- **AND** the declared property remains independently available

#### Scenario: Verified default names and explicit spellings

- **WHEN** a consumer requests ordinary completion on an empty tag for a verified implicit or enabled `readOnly`
- **THEN** the only candidate for that field is `readonly` and its definition selects `readOnly`
- **AND** explicit `isReadOnly` replaces that candidate with the exact configured alias, while a declaration-only field without attribute evidence contributes neither name
