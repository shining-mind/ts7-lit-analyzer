# Spec Delta

## MODIFIED Requirements

### Requirement: Core binding decisions from checker evidence

For supported expression-only bindings the core SHALL choose the correct target and apply the configured property, boolean and listener rules. It SHALL preserve the distinction between incompatible, unavailable and unsupported values. For a property write the captured checker SHALL decide assignability from the expression type to the member write type. Listeners and `handleEvent` members SHALL also pass if their type matches the captured snapshot's global `Function` by identity.

#### Scenario: Property assignment uses the setter and hover uses the getter

- **WHEN** a setter accepts a string that its numeric getter cannot return
- **THEN** the property binding accepts that string using the setter type, hover shows the numeric read type and a missing write target remains unavailable

#### Scenario: Boolean source and target are checked independently

- **WHEN** a boolean attribute maps to a property through an alias
- **THEN** a nullable boolean source is accepted for a boolean target, a string source fails the source check and a boolean source with a string target fails the target check with `no-invalid-boolean-binding`

#### Scenario: Boolean combinations and constraints

- **WHEN** the binding source or target uses a union, intersection or type parameter
- **THEN** all source union branches must qualify, one qualifying source intersection branch suffices and a boolean-compatible target branch suffices, with available constraints followed and an unconstrained source reported as incomplete

#### Scenario: Unconstrained boolean operands

- **WHEN** an unconstrained type parameter is the source of a boolean binding
- **THEN** the analysis reports incomplete evidence
- **AND** a valid boolean source paired with an unconstrained target fails the target check with `no-invalid-boolean-binding`

#### Scenario: Event object with a named method

- **WHEN** an event value has no call signatures but has a `handleEvent` member
- **THEN** a callable or explicit any member is accepted, a numeric member yields `no-noncallable-event-binding` and an erroneous or unknown member yields `binding-type-unavailable`

#### Scenario: Nullable, broad and erroneous inputs

- **WHEN** a boolean source with a boolean target or an event listener has type explicit any, never, null or undefined
- **THEN** it passes that local check, while unknown and erroneous expressions yield incomplete evidence even if the native error type also looks like any

#### Scenario: Event union

- **WHEN** a listener is a union of a function, a callable listener object and null
- **THEN** it is accepted and adding a number branch produces a non-callable listener diagnostic at the event name excluding the modifier

#### Scenario: Identity despite a missing signature

- **WHEN** a listener or its `handleEvent` member resolves to the global `Function` type directly or through an alias, even with no exposed call signature
- **THEN** the core accepts it without incomplete coverage
- **AND** an unrelated module-local `Function` with no call signature or callable method still fails as a listener
- **AND** a missing expression type, an unresolved type annotation or an unknown method type still produces `binding-type-unavailable` without a speculative error
