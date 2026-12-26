# Spec Delta

## ADDED Requirements

### Requirement: Shared HTML and component target evidence

Core SHALL resolve HTML vocabulary, element namespace, native attribute identity, reflected property, conversion and effective component alias as shared binding evidence. Attribute names MUST NOT be inferred from DOM properties alone, and HTML evidence MUST NOT leak into SVG targets.

#### Scenario: Native and custom vocabulary share one lookup

- **WHEN** target resolution and editor features inspect a tag-specific native attribute, a global attribute or a session-local HTML attribute
- **THEN** they receive the same applicable name, documentation, value constraints and conversion evidence for the receiving element
- **AND** a tag-local name does not become valid on an unrelated element, while reflected property identity and inbound conversion remain distinct from attribute identity

#### Scenario: Namespaces and presence names retain their semantics

- **WHEN** analysis encounters a `data-*` presence binding or the same spelling in HTML and SVG
- **THEN** the applicable namespace and attribute evidence determine the result without treating every DOM property as an HTML attribute or applying HTML vocabulary to SVG
- **AND** an unavailable receiver or platform library remains incomplete rather than becoming a guessed known or absent target

#### Scenario: An inherited alias has one effective target

- **WHEN** a component inherits a field whose configured attribute alias differs from its property name
- **THEN** diagnostics and markup features resolve that spelling to the same backing member with HTML casing normalization only where applicable
- **AND** a displaced or disabled alias is not restored through the property name, and unavailable member or conversion evidence does not erase the independently known name

### Requirement: Explicit event name evidence

Core SHALL distinguish known, proven-absent and unavailable event evidence. While `no-unknown-event` is active, it SHALL report only proven absence and unavailable evidence SHALL produce coverage without a speculative name diagnostic. Disabling that name check SHALL skip its coverage work.

#### Scenario: Documented and platform events are known

- **WHEN** an expression-only listener names an applicable declared, inherited, dispatched, native or session-local documented event
- **THEN** its event evidence is known and produces no `no-unknown-event` diagnostic
- **AND** listener callability remains an independent check and event names retain their case-sensitive spelling

#### Scenario: Complete evidence proves an event absent

- **WHEN** component and applicable platform evidence are complete and none contains the requested event name
- **THEN** the event evidence is absent and enabled `no-unknown-event` identifies the original name excluding `@`
- **AND** disabling the rule suppresses only that diagnostic and does not change the underlying event evidence or listener checks

#### Scenario: Positive evidence survives incomplete component documentation

- **WHEN** one component has incomplete event documentation and bindings name an applicable native `click`, a confirmed component `custom` event and an unmatched `unknown` event
- **THEN** `click` and `custom` are known without name-check coverage issues, while only `unknown` is unavailable
- **AND** the unmatched name receives no speculative unknown-event diagnostic

#### Scenario: Documentation coverage is incomplete without a positive match

- **WHEN** no applicable source establishes the requested event name and component event documentation or another required event source is incomplete
- **THEN** the event evidence is unavailable, no unknown-event warning is issued and the active name check is reported as incomplete
- **AND** independently eligible completion, hover and definition evidence remains available with the rule enabled or disabled

#### Scenario: Name-check coverage follows rule activity and suppression

- **WHEN** an unmatched event has unavailable name evidence and a valid listener
- **THEN** `no-unknown-event: off` produces neither a name diagnostic nor its coverage issue
- **AND** `warn` or `error` produces the coverage issue without a name diagnostic, and HTML suppression also leaves that coverage issue intact
- **AND** independent listener callability checking continues in every configuration
