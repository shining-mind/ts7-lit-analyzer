## MODIFIED Requirements

### Requirement: Verified generic receivers for property writes

Core SHALL use the checker's instantiated field on an unambiguous global tag mapping to the same generic class, subject to registry write evidence. Without that mapping all property bindings to known members of the class SHALL be incomplete, even for independent members. Reads, member references and attribute conversion SHALL retain existing evidence. Ordinary classes and subclasses with fixed base arguments MUST NOT require a mapping for property checks.

#### Scenario: Scoped instance lookup

- **WHEN** source or declaration files provide a generic component and an unambiguous global mapping with explicit or defaulted arguments
- **THEN** eager and lazy analysis use the instantiated writable field in the same project and snapshot as the expression
- **AND** an edit to the component or mapping invalidates dependent writes even when the consumer text is unchanged, with the same results as a fresh analysis

#### Scenario: Unavailable substitution

- **WHEN** a generic component has a missing, module-local, ambiguous or wrong-owner mapping, or the selected field exposes a checker error within the supported forms
- **THEN** analysis reports incomplete coverage without comparing against an open parameter, inventing `any`, trusting a display string or inferring a type from the bound value
- **AND** an explicit checker `any` argument is distinct from an error type, a known property stays known and unrelated concrete mismatches remain reportable

#### Scenario: Checker reduction is authoritative

- **WHEN** TS7 has reduced the selected field to a usable type even though a type expression in the component has a separate TypeScript error
- **THEN** the binding receives the checker verdict for that field, including a mismatch if the source is incompatible
- **AND** analysis does not reconstruct the type's origin or discard the result because of an earlier reduction

#### Scenario: Write restrictions survive instantiation

- **WHEN** a mapped generic component exposes an inherited asymmetric accessor, a getter-only field, a readonly field or a setter whose required substitution cannot be resolved
- **THEN** the verified setter uses its parameter even when its getter is narrower, and unavailable writes remain incomplete without using a read type or falling back to a base
- **AND** reads, hover and attribute conversion use their existing declaration evidence

#### Scenario: Setter parameter on the component

- **WHEN** on a verified receiver a public setter accepts `string | number` while the getter returns `number`
- **THEN** a string passes and a boolean fails against the setter parameter
- **AND** a setter exposing an unbound component parameter or `this` remains incomplete for either value

#### Scenario: Partially available receiver

- **WHEN** a tag maps to a class with a known first argument and an erroneous second argument
- **THEN** a write to a field with the first argument retains its direct checker verdict, while a field whose write type is the checker error is incomplete

## ADDED Requirements

### Requirement: Bounded inspection of write types

Inspection SHALL be limited to exposed checker errors on instantiated fields and setter parameters, plus unbound parameters and receiver-dependent `this` on setter parameters only. It MUST NOT reconstruct the origin of a reduced type, substitute arguments or infer a receiver from a value. Extending the cases below requires a concrete failure from actual use and a separate specification decision with a regression case.

#### Scenario: Supported type forms

- **WHEN** inspecting the selected checker type
- **THEN** the supported edges are reference and alias arguments, union and intersection constituents, template literal substitutions, index and string mapping targets, indexed access operands, conditional operands and branches, mapped constraints and templates, and anonymous object properties, call and construct signatures and index values
- **AND** signature inspection includes parameter types, type parameter constraints and defaults, this parameters, predicates and returns, including constraints of inferred parameters
- **AND** inspection stops at named applications after their arguments and visits each checker type at most once per inspection

#### Scenario: Field and setter boundaries

- **WHEN** a mapped field contains a local generic callback or a conditional with `infer`
- **THEN** the checker decides assignability unless the inspected field exposes an error, including an error nested in an array or callback return
- **AND** a setter may bind its own signature, mapped or inferred parameters, but an open component parameter in either conditional branch or an inferred constraint makes that setter unavailable
