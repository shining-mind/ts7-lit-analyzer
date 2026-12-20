# Spec Delta

## ADDED Requirements

### Requirement: Session-local HTML vocabulary

Core SHALL accept an immutable per-session vocabulary of configured tags, tag-local and global attributes and events. It SHALL use this positive evidence in unknown-name diagnostics without creating component declarations, inferred properties, runtime registrations, imports, conversions or TypeScript types.

#### Scenario: Name scopes and casing

- **WHEN** a session knows global tag `x-host`, global attribute `tenant`, global event `ready` and an additional `tone` attribute on `button`
- **THEN** the matching names pass their enabled unknown-name rules and `tone` remains unknown on an unrelated native element with complete evidence
- **AND** HTML tag and attribute comparisons use HTML case normalization, while explicit event names retain case
- **AND** when only `ready` is configured and other event evidence is complete, `@ready` passes while `@Ready` receives the enabled unknown-event diagnostic
- **AND** an `onready` attribute in HTML data also supplies event `ready` at that attribute's scope

#### Scenario: Existing member and independent checks

- **WHEN** global HTML data admits an attribute named `count` and a registered component declares a numeric property of the same name
- **THEN** an incompatible property write still produces the core diagnostic at the original name and a valid write passes
- **AND** an explicit component mapping, verified disablement or rename retains precedence for that member
- **AND** an allowed event name with a numeric listener still fails the listener rule and a known global tag alone proves no registration for import checks

#### Scenario: Partial evidence stays partial

- **WHEN** a tag exists only in custom data and a property binding requires an unavailable write type
- **THEN** no unknown-tag diagnostic is reported, the required unsupported check remains incomplete and omitted members alone prove no negative
- **AND** suppression applies to diagnostics only and does not erase the coverage issue

#### Scenario: Session isolation

- **WHEN** two sessions share a project with different vocabularies and the original inputs are mutated after session creation
- **THEN** each session retains its own original behavior in eager and lazy analysis, including repeated calls after an edit
- **AND** sessions without custom data retain their existing defaults

### Requirement: Explicit HTML value constraints

Core SHALL apply supported HTML data choices to otherwise unconstrained ordinary HTML attributes. Applicable global and tag-local text choices SHALL merge independently of input order. Stronger platform and component semantics retain priority. A finite list constrains literal text without authorizing guessed checker assignments. Required unknown checks SHALL remain incomplete.

#### Scenario: Enumerated text

- **WHEN** `tone` allows `dark` and `light` on a button through inline values or a referenced value set
- **THEN** `tone="dark"` passes and `tone="other"` yields one `no-incompatible-type-binding` on the original attribute name with the configured severity
- **AND** equivalent definitions merge without duplicate diagnostics, conflicting lists at the same scope admit the union of documented choices, and an unconstrained definition at that scope prevents an inferred closed list
- **AND** an attribute with no choices accepts ordinary text without an inferred type constraint

#### Scenario: Combine global and tag-local choices

- **WHEN** global `tone` allows `dark` and button-local `tone` allows `light`
- **THEN** a button accepts either value, a div accepts only `dark` and both reject `other` with one incompatibility and no coverage issue
- **AND** either input order and repeated definitions yield the same outcomes

#### Scenario: Open and finite text definitions

- **WHEN** global `tone` allows only `dark` and button-local `tone` has no value constraint
- **THEN** a button accepts arbitrary text and a div still rejects `light`
- **WHEN** the global definition is unconstrained and only the button-local definition lists choices
- **THEN** both elements accept arbitrary text without a finite-set diagnostic or issue

#### Scenario: Stronger evidence survives vocabulary merging

- **WHEN** custom data permits `dir="other"` or opens the value list for a component attribute whose verified String conversion targets `"dark" | "light"`
- **THEN** the platform still rejects the invalid direction and the component still rejects `other`
- **AND** neither result acquires an extra custom-data diagnostic or issue

#### Scenario: Known alternatives and opaque output

- **WHEN** a configured finite `tone` accepts only `dark` and `light` and an ordinary attribute receives a single expression
- **THEN** `"dark" | "light"` passes with no issue, and each of `string` and `"dark" | "other"` yields exactly one `no-incompatible-type-binding` on the name and no coverage issue
- **AND** an opaque directive with unknown output yields only one `unsupported-lit-binding-value` issue
- **AND** a union of `"other"` and that directive yields one incompatibility and one issue, each for its own alternative
- **AND** suppressing or disabling the diagnostic preserves the issue without converting a known incompatibility into incomplete coverage

#### Scenario: Presence and expression checks

- **WHEN** custom HTML data uses the reserved boolean value set `v` for an otherwise unconstrained attribute
- **THEN** a boolean toggle follows existing boolean source rules, including a diagnostic for a numeric expression
- **AND** an unresolvable expression or unprovable mixed serialization alone remains incomplete without a speculative value diagnostic or a synthetic checker type
- **AND** rule disabling, HTML suppression and diagnostic precedence apply exactly as for built-in HTML data
