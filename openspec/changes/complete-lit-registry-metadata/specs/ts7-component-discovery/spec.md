## ADDED Requirements

### Requirement: Effective Lit attribute names

Discovery SHALL apply Lit's default lowercasing only to reactive properties with an implicit or enabled attribute. It SHALL preserve exact explicit names and JavaScript property names. Decorators, supported compiled decorators and literal static property fields or getters SHALL give equivalent results for equivalent configuration.

#### Scenario: Implicit and enabled names

- **WHEN** a reactive `readOnly` has no attribute option or sets `attribute: true`
- **THEN** the CEM field `readOnly` points to `readonly` and exactly one corresponding attribute points back to `readOnly`
- **AND** reflection evidence stays attached to the original property

#### Scenario: Explicit attribute name

- **WHEN** `readOnly` has `attribute: 'is-read-only'`
- **THEN** its only reactive attribute is `is-read-only` with the configured spelling and the backing property remains `readOnly`

#### Scenario: Explicit name equals the lowercase default

- **WHEN** `readOnly` has `attribute: 'readonly'`
- **THEN** exactly one `readonly` attribute maps to `readOnly` and its evidence identifies the explicit option
- **AND** discovery adds no implicit `readOnly` attribute

#### Scenario: Disabled attribute or internal state

- **WHEN** a subclass sets `attribute: false`, uses `@state` or specifies `state: true` for a previously mapped property
- **THEN** the derived field has no reactive attribute and neither the inherited alias nor a default mapping survives

#### Scenario: Inherited metadata from a dependency

- **WHEN** an included package declares an inherited property in a declaration file and supplies its reactive options in the matching implementation
- **THEN** the derived component exposes the effective mapping with implementation provenance and the declaration supplies the member and checker type
- **AND** a subclass declaration that can override the member takes precedence even when its options are unresolved

#### Scenario: Missing evidence

- **WHEN** a declaration-only dependency exposes a camel-case property without any reactive or attribute evidence
- **THEN** discovery does not infer a corresponding attribute or invent conversion defaults
- **AND** explicit vanilla observed names and documented names remain unchanged

### Requirement: Scope of uncertain reactive configuration

Discovery SHALL respect the order and scope of configuration writes. A nearer unresolved override SHALL suppress every reactive mapping it could replace. While the effective mapping remains uncertain, discovery SHALL report incomplete attribute coverage at the responsible location and expose neither an inherited alias nor a guessed default for that member. Proven independent mappings and checker-backed member types SHALL remain available.

#### Scenario: A named subclass override has unresolved options

- **WHEN** a base maps `readOnly` to `base-read-only` and a subclass redeclares it with `@property(options)` whose options cannot be resolved
- **THEN** the derived record reports incomplete attribute coverage at the subclass `options` expression and exposes neither `base-read-only` nor `readonly` for that property
- **AND** the base record and the mapping of an unrelated property remain intact

#### Scenario: An unknown write inside one member's options

- **WHEN** a computed key or spread inside the options for `readOnly` may change `attribute` or `state`
- **THEN** only that member's potentially overwritten facts become uncertain
- **AND** a later explicit `attribute` alone cannot prove an enabled mapping while `state` is still unknown
- **AND** later explicit writes proving `state: false` and `attribute: 'final-name'` restore that mapping

#### Scenario: An unknown write in the subclass property map

- **WHEN** an unresolved computed key or general spread in `static properties` can replace inherited `readOnly` and an earlier local `labelText` entry, followed by a literal `labelText` entry with `attribute: 'final-label'`
- **THEN** discovery suppresses the inherited and earlier local mappings, exposes only `final-label` for `labelText` and leaves `readOnly` unresolved
- **AND** the issue identifies the computed key or spread and proven unaffected mappings survive

#### Scenario: A known superclass property spread respects write order

- **WHEN** a supported `...super.properties` supplies a known `readOnly` configuration and the subclass also writes a literal configuration for that key
- **THEN** the later write determines the mapping in either order and the known spread alone causes no uncertainty
- **AND** the spread restores only keys actually present in the superclass property map

### Requirement: Conversion options and declared property types

Discovery SHALL retain explicit Lit `type` and `converter` evidence with the member, configuration origin and option source ranges. It SHALL distinguish known references and inline forms from unresolved values without executing user code. The checker SHALL remain the sole authority for read types, write types and assignability.

#### Scenario: Conversion through String preserves a declared union

- **WHEN** a Lit property typed as `'compact' | 'full'` specifies `type: String` and a custom converter
- **THEN** discovery exposes both options independently of the union
- **AND** same-snapshot property writes accept `'compact'` and reject `'other'`

#### Scenario: JavaScript-only union

- **WHEN** an imported JavaScript-only component declares the same union through JSDoc
- **THEN** checker-backed queries preserve both alternatives and reject an out-of-union write without requiring a manifest, declarations or edits to the consumer configuration

#### Scenario: Converter forms and uncertainty

- **WHEN** a supported property specifies a named converter, inline function, object with conversion methods or computed converter value
- **THEN** the result records the reference, inline form and available conversion directions, or explicit uncertainty with evidence as applicable
- **AND** a shadowed constructor name alone never proves a built-in conversion and no converter body is evaluated

#### Scenario: Configuration changes across snapshots

- **WHEN** an overlay changes only a base or dependency implementation's options and is subsequently removed
- **THEN** eager collection and lazy enrichment expose the updated and restored evidence and mappings in the corresponding snapshots
- **AND** retained views preserve their own evidence and unrelated component records remain eligible for reuse
