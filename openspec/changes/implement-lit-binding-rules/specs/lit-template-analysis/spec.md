# Spec Delta

## MODIFIED Requirements

### Requirement: Tolerant expression-only binding extraction

The analyzer SHALL identify elements and expression-only property, boolean-attribute, and event-listener bindings with exact name and expression ranges. Incomplete markup MUST NOT crash analysis or invent a successful semantic result. Ordinary attributes, child and element parts SHALL retain the structure and original spans needed for supported rules. Unsupported shapes MUST NOT receive speculative verdicts.

#### Scenario: Expression-only property binding

- **WHEN** a template contains `<counter-element .count=${'bad'}></counter-element>`
- **THEN** a property part identifies element `counter-element`, property `count`, and the `'bad'` expression range

#### Scenario: Boolean and event bindings

- **WHEN** a template contains `?active=${value}` or `@change=${handler}`
- **THEN** the corresponding binding retains its exact name range excluding the modifier and its single expression range

#### Scenario: Incomplete markup

- **WHEN** a template has an unfinished start tag, attribute, value, or closing tag
- **THEN** extraction returns all reliably identified records and marks uncertain semantic regions incomplete instead of throwing

#### Scenario: Mixed or unsupported value

- **WHEN** a supported binding combines static text and expressions, or a template uses an ordinary attribute, child, or element binding
- **THEN** reliable structure, static text and interpolation order remain available for applicable rules, and unsupported mixed property, event or boolean values receive no fabricated assignment or callability verdict

#### Scenario: Unquoted expression before self-closing tag end

- **WHEN** a template contains an expression-only binding such as `<input @input=${handler}/>`
- **THEN** virtual marker preparation separates the expression from `/>` without shifting source ranges, and the binding remains expression-only

#### Scenario: RCDATA and RAWTEXT closing tags

- **WHEN** a template closes and then reopens markup after `textarea`, `title`, `style`, or `script`, including mixed casing, whitespace, expressions, or a false closing suffix
- **THEN** lexical state leaves text mode only for an exact case-insensitive closing tag, resumes bindings and completion after it, and rejects false suffixes without rescanning the candidate

#### Scenario: Interrupted raw-text closing candidate

- **WHEN** another `<` interrupts a possible RCDATA/RAWTEXT closing tag, a matched name is followed by `/` or non-HTML whitespace, or `/` begins an unquoted attribute value
- **THEN** the interrupting `<` is reconsidered as the next candidate in the same linear pass, only HTML whitespace, `/`, or `>` accept the matched closing name, and the slash-valued attribute does not make its element self-closing

#### Scenario: Nearest child owner

- **WHEN** nested elements contain a child expression, including after a closed sibling or void element
- **THEN** its structural record identifies the nearest containing element rather than an outer ancestor or a closed sibling

#### Scenario: HTML lexical context

- **WHEN** expressions or feature positions occur after quoted `>`, inside comments or declarations, in RCDATA/RAWTEXT, in ordinary text containing `<`, or in unfinished start tags with existing attributes
- **THEN** marker preparation, fallback recovery, and completion use one-pass lexical state, complete comment/doctype delimiters, parse5 tag casing, and same-tag attribute evidence rather than treating those characters as tag boundaries or rescanning the whole prefix

### Requirement: Local checker-backed binding diagnostics

Property and boolean checks SHALL use real types in one project and snapshot. Events SHALL check callability or a callable `handleEvent`. Core rules SHALL preserve `no-incompatible-type-binding` for property and boolean source mismatches and ordinary incompatible element values and `no-noncallable-event-binding` for non-callable listeners. Invalid toggle targets SHALL use `no-invalid-boolean-binding`. Display text, synthetic nodes and approximations MUST NOT replace checker types.

#### Scenario: Incompatible property expression

- **WHEN** `counter-element.count` has type `number` and a template binds `.count=${'bad'}`
- **THEN** the result contains `no-incompatible-type-binding` with source and target type text and the exact `count` source range excluding the dot

#### Scenario: Compatible property expression

- **WHEN** the same member is bound to an expression of type `number`
- **THEN** no incompatible-type diagnostic is emitted

#### Scenario: Asymmetric accessor write type

- **WHEN** a property has different getter and setter types
- **THEN** property assignability uses the setter parameter type from the current checker snapshot, while hover retains the getter read type

#### Scenario: Generic or readonly write target is unavailable

- **WHEN** a setter requires instance-generic substitution that the public TS7 API cannot provide, or a property is getter-only or `readonly`
- **THEN** analysis reports an unavailable write target instead of approximate substitution or a successful assignment check

#### Scenario: Unsupported Lit runtime value

- **WHEN** a binding receives a canonical `DirectiveResult` with unknown behavior, including a union or type-parameter constraint containing one
- **THEN** the core checks each proven part outcome and reports unresolved outcomes as incomplete, without comparing directive wrappers or sentinels as ordinary values

#### Scenario: Erroneous event member type

- **WHEN** an event listener object has an erroneous `handleEvent` type
- **THEN** analysis reports incomplete semantics rather than treating the error type as explicit `any`

#### Scenario: Shared constraints are not cycles

- **WHEN** sibling union or intersection branches share a type-parameter constraint
- **THEN** each branch is classified independently without reporting a false cycle, while a genuine recursive constraint remains incomplete and directive outcomes are checked only where proven

#### Scenario: Unsaved member type change

- **WHEN** an overlay changes `count` from `number` to `string`
- **THEN** successor analysis accepts the string expression and previous-snapshot analysis retains its original result

#### Scenario: Boolean binding policy

- **WHEN** an expression-only `?active=${value}` binding is checked against a known component member
- **THEN** the local check preserves the legacy `boolean | null | undefined` source policy and boolean target requirement, while documentation identifies this as stricter than Lit's truthiness-based runtime

#### Scenario: Callable event listener

- **WHEN** an event expression is a function or an object with a callable `handleEvent`
- **THEN** no `no-noncallable-event-binding` diagnostic is emitted

#### Scenario: Non-callable event listener

- **WHEN** an expression-only event binding resolves to a number or another value without callability or a callable `handleEvent`
- **THEN** the result contains `no-noncallable-event-binding` at the exact event-name range excluding `@`

### Requirement: Explicit template-analysis incompleteness

Unknown targets after component and DOM resolution, unavailable expression types, incomplete member semantics, and unsupported binding shapes MUST NOT be presented as successful assignability checks. They SHALL produce explicit analysis issues or absent semantic results without fabricating incompatible-type diagnostics.

#### Scenario: Unknown component

- **WHEN** a property binding names a tag absent from both the current registry and the project's native HTML targets
- **THEN** analysis reports that semantic checking is unavailable and emits no incompatible-type diagnostic

#### Scenario: Unavailable expression type

- **WHEN** the checker cannot supply a usable expression type from the current snapshot
- **THEN** analysis records an issue and does not substitute `any` or a display-text type

#### Scenario: Explicit any

- **WHEN** the checker resolves an explicitly declared `any` source or target type
- **THEN** its checker-provided assignability result is preserved rather than misclassified as an extraction failure

#### Scenario: Unavailable eager member type

- **WHEN** an eager registry record contains a member whose checker type is an error or otherwise unusable
- **THEN** only bindings to that member report unavailable semantics, while valid sibling members remain checkable and hover does not display the erroneous type as verified

### Requirement: Core ownership of Lit value classification

The analyzer core SHALL classify binding values using the captured checker and canonical declaration provenance. It MUST NOT execute template code or rely on binding verdicts supplied by discovery or a host.

#### Scenario: Aliased directive or sentinel

- **WHEN** a property, boolean or event binding receives a canonical `DirectiveResult`, `nothing` or `noChange` through an alias, re-export, constituent or constraint
- **THEN** the core applies the directive or sentinel rules for that part, including any resulting ordinary write, and reserves `unsupported-lit-binding-value` for unsupported outcomes

#### Scenario: Same spelling from another declaration

- **WHEN** a project declares its own unrelated `DirectiveResult`, `nothing`, `noChange` or `StaticValue`
- **THEN** the name alone does not trigger a Lit issue and otherwise supported values receive ordinary analysis

#### Scenario: Uncertainty and unsupported evidence

- **WHEN** a compound type contains an uncertain branch and a proven Lit directive branch in either order
- **THEN** classification is order-independent and preserves evidence of a proven invalid alternative alongside any distinct unresolved outcome
- **AND** an opaque directive remains unsupported, a genuine unresolved constraint cycle yields `binding-type-unavailable` and shared non-recursive constraints remain usable

#### Scenario: Possible static markup

- **WHEN** a static tag interpolation may carry a canonical static value through a base type, constraint or constituent, or its type is too uncertain to exclude one
- **AND** there is no proof that the interpolation supplies a supported element name
- **THEN** the core reports `static-value-uncertainty`, suppresses dependent verdicts in the affected document and still analyzes independent nested templates

### Requirement: Core binding decisions from checker evidence

For supported expression-only bindings the core SHALL choose the correct target and apply the configured property, boolean and listener rules. It SHALL preserve the distinction between incompatible, unavailable and unsupported values. For a property write the captured checker SHALL decide assignability from the expression type to the member write type.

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
