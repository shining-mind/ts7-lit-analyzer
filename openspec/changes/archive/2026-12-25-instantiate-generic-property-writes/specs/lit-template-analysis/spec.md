## ADDED Requirements

### Requirement: Verified generic receivers for property writes

Core SHALL use the current checker's instantiated field on an unambiguous global tag mapping to the same generic class, subject to the registry's write evidence. A write requiring unverified substitution SHALL be incomplete. Lookup MUST preserve independently established write types and keep declaration reads, registration checks and member references independent of the receiving tag.

#### Scenario: Scoped instance lookup

- **WHEN** source or declaration files provide a generic component and an unambiguous global mapping with explicit or defaulted arguments
- **THEN** eager and lazy analysis use the instantiated writable field in the same project and snapshot as the expression
- **AND** an edit to the component or mapping invalidates dependent writes even when the consumer text is unchanged, with the same results as a fresh analysis

#### Scenario: Unavailable substitution

- **WHEN** a property requires a type argument and the mapping is missing, module-local, ambiguous, for a different owner or the selected field still exposes a checker error type or an unbound component parameter
- **THEN** analysis reports incomplete coverage without comparing against an open parameter, inventing `any`, trusting a display string or inferring a type from the bound value
- **AND** an explicit checker `any` argument is distinct from an error type, a known property stays known and unrelated concrete mismatches remain reportable

#### Scenario: Checker reduction is authoritative

- **WHEN** TS7 has reduced the selected field to a usable type even though a type expression in the component has a separate TypeScript error
- **THEN** the binding receives the checker verdict for that field, including a mismatch if the source is incompatible
- **AND** analysis does not reconstruct the type's origin or discard the result because of an earlier reduction

#### Scenario: Write restrictions survive instantiation

- **WHEN** a generic component exposes an inherited asymmetric accessor, a getter-only field, a readonly field or a setter whose required substitution cannot be resolved
- **THEN** the verified setter uses its parameter even when its getter is narrower, and unavailable writes remain incomplete without using a read type or falling back to a base
- **AND** reads, hover and attribute conversion use their existing declaration evidence

#### Scenario: Setter parameter on the component

- **WHEN** a public setter accepts `string | number` while the getter returns `number`
- **THEN** a string passes and a boolean fails against the setter parameter
- **AND** a setter exposing an unbound component parameter or `this` remains incomplete for either value

#### Scenario: Partially available receiver

- **WHEN** a tag maps to a class with a known first argument and an erroneous second argument
- **THEN** a write to a field with the first argument retains its direct checker verdict, while a field whose write type is the checker error is incomplete
