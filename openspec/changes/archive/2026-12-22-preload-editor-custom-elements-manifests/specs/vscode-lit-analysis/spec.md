## MODIFIED Requirements

### Requirement: Editor presentation of recovered dependency facts

VS Code SHALL limit component presentation to confirmed bindings and independently validated public documentation, with provisional names allowed during initial manifest documentation. It SHALL preserve the original spelling and distinguish a property type from an unverified attribute conversion. It SHALL retain the existing declaration or named-document target when supported. A supplementary implementation MUST NOT replace canonical declaration evidence.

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

## ADDED Requirements

### Requirement: Initial manifest documentation

Once the first current TypeScript program has been validated, the ordinary providers MAY present an unambiguous manifest name and untrusted text before the first discovery view commits. VS Code SHALL use its existing presentation, with no source badge, duplicate candidate or implied type. Only the ordinary verified path may supply semantic details, conversions, navigation, value choices, diagnostics or coverage.

#### Scenario: An imported element has documentation before analysis

- **WHEN** the current program identifies supported Lit markup and applicable CEM evidence is ready while discovery is still pending
- **THEN** tag, public instance field, explicitly documented ordinary attribute and event names can be presented with exact ranges and available prose
- **AND** methods, static, nonpublic or readonly fields cannot supply a property insertion, and a field cannot supply a guessed attribute
- **AND** the existing modifier appears exactly once after acceptance, a documented event identifies the tag on which it is offered, and documentation cannot execute commands or active markup

#### Scenario: The initial answer is enriched

- **WHEN** discovery confirms the component class selected for the element and the inherited member and the project publishes its current result
- **THEN** another completion or hover uses the current spelling, documentation and any verified details once, and a new definition request uses the verified declaring target when available
- **AND** an unresolved conversion still grants no conversion-dependent choice and no manifest location substitutes for a declaration or verified documentation span

#### Scenario: An accepted result still has independent documentation

- **WHEN** discovery verifies the component class and its public fields but leaves events undocumented, and the current manifest explicitly documents `opened` for that same class
- **THEN** completion and hover retain that event and its description once without inventing a dispatch type, source target or diagnostic coverage
- **AND** an unconfirmed field-to-attribute association cannot supply an ordinary attribute after admission
- **AND** a later verified event replaces the overlapping presentation while unrelated descriptions remain available

#### Scenario: Initial documentation was stale

- **WHEN** an early response suggested `appearance` and discovery settles `variant-name` or disables the mapping
- **THEN** no subsequent delivered response revives the displaced alias for that field, even when the original lookup finishes late or another capability remains incomplete
- **AND** verifying the component class selected for the element later can correct future responses without rewriting an insertion the user already accepted
- **AND** Problems, strict CLI diagnostics and incomplete coverage agree with ordinary discovery on the same inputs

#### Scenario: No suitable documented candidate exists

- **WHEN** no candidate matches the requested context or prefix, the tag maps to more than one possible component class or the request requires a verified answer
- **THEN** an empty preliminary result cannot end the normal wait for current analysis
- **AND** the normal providers remain available for native tags, unopened registering roots, inherited bindings and other supported templates without duplicate registration or duplicate answers
