## ADDED Requirements

### Requirement: Public member configuration evidence

The registry SHALL expose discovery's serializable member configuration evidence unchanged alongside the effective attribute mapping. Option provenance SHALL remain separate from CEM type text and opaque semantic references. Consumers SHALL be able to distinguish unavailable, unresolved and explicitly supplied options without a framework-specific registry API.

#### Scenario: Exact name lookup

- **WHEN** a collected component has the default Lit mapping for `readOnly`
- **THEN** resolving `readonly` identifies the property `readOnly` and looking up the property uses its original case
- **AND** resolving `readOnly` as an attribute does not silently introduce a second alias

#### Scenario: Explicit alias through enrichment

- **WHEN** an indexed component with `attribute: 'is-read-only'` is enriched on demand
- **THEN** uncollected metadata was distinguishable from absent options before enrichment
- **AND** the enriched view agrees with eager collection, resolves only the configured name for that property and preserves option evidence across a JSON round trip

#### Scenario: Unresolved override preserves property access

- **WHEN** a subclass replaces the configuration of `readOnly` with unresolved options and the base exposes `base-read-only`
- **THEN** eager and enriched registry views resolve neither `base-read-only` nor `readonly` to the derived property and report incomplete attribute coverage with the subclass issue
- **AND** the derived property remains available by its original name with its checker-backed type and unrelated aliases remain usable
- **AND** removing the override in a successor snapshot restores the inherited mapping without changing a retained view

#### Scenario: Evidence remains host safe

- **WHEN** the registry exposes options backed by an unsaved converter declaration
- **THEN** the record identifies the member, strategy, option, form, file and range without exposing source bodies, live functions or native objects
- **AND** reading evidence performs no additional type query and yields no binding verdict
