# Spec Delta

## ADDED Requirements

### Requirement: Direct expression analysis on the shared snapshot

The analyzer core SHALL use TypeScript 7 directly for consumer expression lookup, type inspection and binding checks on the final project snapshot shared with embedded discovery. The expression and any member target MUST resolve through the same checker. The core MUST NOT start another program for binding analysis, use a discovery binding adapter or request a general type graph through the registry.

#### Scenario: Property binding after program expansion

- **WHEN** a caller creates template analysis from a registry session and a dependency supplying the target setter requires additional program roots
- **THEN** the expression and setter parameter resolve against the final program after expansion and the core performs the comparison on that checker
- **AND** the caller supplies no TypeScript context and template analysis starts no additional TS7 client

#### Scenario: An expression spans multiple tokens

- **WHEN** a property binding contains a call or conditional whose complete expression has a different type from its first token
- **THEN** the core checks the complete expression at the original source range in the captured program and reports the corresponding type and binding range

#### Scenario: Expression before lazy enrichment

- **WHEN** the core resolves an expression before the target component has been enriched
- **THEN** the expression lookup requires no unrelated member collection and the eventual check uses the same final program and checker as the enriched target

#### Scenario: Invalid target identity

- **WHEN** a target belongs to another project, has the wrong handle kind or has no valid resolution in the captured snapshot
- **THEN** no checker comparison uses that target and no verdict is inferred from documentation or matching display text

### Requirement: Core ownership of Lit value classification

The analyzer core SHALL classify binding values using the captured checker and canonical declaration provenance. It MUST NOT execute template code or rely on binding verdicts supplied by discovery or a host.

#### Scenario: Aliased directive or sentinel

- **WHEN** a property, boolean or event binding receives a canonical `DirectiveResult`, `nothing` or `noChange` through an alias, re-export, constituent or constraint
- **THEN** the core reports `unsupported-lit-binding-value` without attempting an ordinary comparison or issuing an incompatibility diagnostic

#### Scenario: Same spelling from another declaration

- **WHEN** a project declares its own unrelated `DirectiveResult`, `nothing`, `noChange` or `StaticValue`
- **THEN** the name alone does not trigger a Lit issue and otherwise supported values receive ordinary analysis

#### Scenario: Uncertainty and unsupported evidence

- **WHEN** a compound type contains an uncertain branch and a proven Lit directive branch in either order
- **THEN** unsupported evidence takes precedence, while a genuine unresolved constraint cycle alone yields `binding-type-unavailable` and shared non-recursive constraints remain usable

#### Scenario: Possible static markup

- **WHEN** a static tag interpolation may carry a canonical static value through a base type, constraint or constituent, or its type is too uncertain to exclude one
- **THEN** the core reports `static-value-uncertainty`, suppresses dependent verdicts in the affected document and still analyzes independent nested templates

### Requirement: Core binding decisions from checker evidence

For supported expression-only bindings the core SHALL choose the correct target and apply the existing local property, boolean and listener policies. It SHALL preserve the distinction between incompatible, unavailable and unsupported values. For a property write the captured checker SHALL decide assignability from the expression type to the member write type.

#### Scenario: Property assignment uses the setter and hover uses the getter

- **WHEN** a setter accepts a string that its numeric getter cannot return
- **THEN** the property binding accepts that string using the setter type, hover shows the numeric read type and a missing write target remains unavailable

#### Scenario: Boolean source and target are checked independently

- **WHEN** a boolean attribute maps to a property through an alias
- **THEN** a nullable boolean source is accepted for a boolean target, a string source fails the source check and a boolean source with a string target fails the target check

#### Scenario: Boolean combinations and constraints

- **WHEN** the binding source or target uses a union, intersection or type parameter
- **THEN** all source union branches must qualify, one qualifying source intersection branch suffices and a boolean-compatible target branch suffices, with available constraints followed and an unconstrained source reported as incomplete

#### Scenario: Unconstrained boolean operands

- **WHEN** an unconstrained type parameter is the source of a boolean binding
- **THEN** the analysis reports incomplete evidence
- **AND** a valid boolean source paired with an unconstrained target fails the target check

#### Scenario: Event object with a named method

- **WHEN** an event value has no call signatures but has a `handleEvent` member
- **THEN** a callable or explicit any member is accepted, a numeric member yields `no-noncallable-event-binding` and an erroneous or unknown member yields `binding-type-unavailable`

#### Scenario: Nullable, broad and erroneous inputs

- **WHEN** a boolean source with a boolean target or an event listener has type explicit any, never, null or undefined
- **THEN** it passes that local check, while unknown and erroneous expressions yield incomplete evidence even if the native error type also looks like any

#### Scenario: Event union

- **WHEN** a listener is a union of a function, a callable listener object and null
- **THEN** it is accepted and adding a number branch produces a non-callable listener diagnostic at the event name excluding the modifier

### Requirement: Host-independent results after policy migration

The core SHALL preserve the public template analysis and property feature contracts across eager and lazy operation. It MUST NOT expose checker facts, internal policy objects or additional framework selection parameters through host-facing results.

#### Scenario: Same consumer under eager and lazy analysis

- **WHEN** the same admitted consumer binds to a component from a referenced project or a dependency in both modes
- **THEN** equivalent inputs yield the same diagnostic identifiers, severity, type text, issue codes, UTF-16 ranges, hover, definition and completion results without inspecting dependency render bodies

#### Scenario: Corrected binding and overlay removal

- **WHEN** an overlay fixes an invalid binding and is subsequently removed
- **THEN** the diagnostic disappears and returns at its original range on a new snapshot without reusing stale types or changing earlier immutable results

### Requirement: Publication after lazy enrichment

Template analysis and property features SHALL track the generation of the view they use. After adopting the view from their own enrichment, they SHALL validate that view against the current project, context, snapshot and generation before publication or return. Published analysis SHALL carry the adopted generation. A superseded operation MUST NOT publish or relabel an older result as current.

#### Scenario: An analysis publishes the enriched generation

- **WHEN** extraction uses generation G and the operation's own enrichment returns generation H on the same captured context and snapshot
- **THEN** analysis uses the enriched members and publishes a result with generation H while H is current
- **AND** a cached analysis from G cannot satisfy a feature request for H

#### Scenario: Completion enriches a component on demand

- **WHEN** property completion starts from a current analysis and its own enrichment advances the view generation within the captured snapshot
- **THEN** completion reads members from the refreshed view and checks its generation before returning items or an empty result
- **AND** the earlier immutable analysis retains its original generation

#### Scenario: A concurrent refresh overtakes publication

- **WHEN** another operation advances the registry generation after the last view adopted by an analysis or feature request but before it returns
- **THEN** the request rejects as superseded even on the same snapshot, without publishing pending documents, replacing the last analysis or returning stale feature data

### Requirement: Lifetime of direct template checks

The core SHALL hold the captured native snapshot for all outstanding work in a template operation, including parallel lookups. Cancellation and supersession MUST prevent publication of stale diagnostics, documents, feature results or semantic cache entries. Physical retention MUST NOT make a predecessor's expressions valid in a successor.

#### Scenario: An edit evicts a snapshot during a check

- **WHEN** an overlay replaces a snapshot with retention bound zero or repeated updates evict it at a positive bound while an expression check is pending
- **THEN** updates can commit, outstanding work retains its original checker until settled and the superseded analysis publishes no result
- **AND** a fresh analysis uses current expressions and targets even if immutable document structure is reused

#### Scenario: One operand fails while the other is pending

- **WHEN** one operand lookup fails while a second lookup still uses the checker and the session starts closing
- **THEN** the failed operation produces no verdict, new work is rejected and the client closes only after the remaining work and snapshot cleanup finish

#### Scenario: Cancelled checks can be retried

- **WHEN** a caller cancels a check before dispatch or while checker work is pending
- **THEN** pre-cancelled work sends no request, late answers cannot replace the last published analysis and a later live request can succeed
