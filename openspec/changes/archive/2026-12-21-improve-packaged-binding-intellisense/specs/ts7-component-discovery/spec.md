## ADDED Requirements

### Requirement: Installed base identity through a bundled mixin

For declaration-backed components, discovery SHALL recover confirmed facts on an exported class and its uniquely declared base when an installed implementation applies an imported, base-preserving mixin to that base. A flattened import and a barrel MUST establish the same installed export inside the existing trusted package boundary. Declaration ownership, helper verification, artifact budgets and precedence rules remain in force.

#### Scenario: An installed implementation bypasses a barrel

- **WHEN** a declaration extends a constructor intersection with one `typeof Base` and the installed JS calls a single matching imported mixin with that named base
- **AND** the declaration imports Base from a barrel which the JS also loads and whose corresponding named export resolves to the same module and export used directly by the call
- **THEN** a verified property decorator on a direct anonymous class assigned to the exported Base variable contributes its mapping to the subclass
- **AND** a verified property on the subclass also applies when its named class initializer returns the same temporary after initializing form association, styles and shadow root options
- **AND** an ordinary field or a field decorated only by an unrelated library supplies no implicit attribute

#### Scenario: A route or class cannot be proved

- **WHEN** a barrel or its direct target disagrees, a name is shadowed, multiple bases are possible, a mixin does not preserve its argument, the class or prototype is replaced, or an initializer mutates property metadata outside a supported shape
- **THEN** no unverified owner or binding is admitted from that route
- **AND** independently verified declarations and unrelated owners remain available

#### Scenario: A watched barrel changes

- **WHEN** a confirmed re-export is redirected or restored while the consumer stays open
- **THEN** recovery re-evaluates the affected relationship against current installed artifacts
- **AND** typing in an unrelated consumer template does not reread or reparse those artifacts

#### Scenario: The mixin is re-exported

- **WHEN** the installed call names a mixin exported through a declaration barrel, including a star export
- **THEN** its selected module, resolution mode and package instance must identify one exported value and its single parameter must be the same type parameter preserved by the constructor intersection
- **AND** the additional instance declaration must be identical to the one in the subclass declaration, even if a different package copy has a structurally equal namesake
- **AND** type-only exports, ambiguous stars, incompatible overloads and unresolved or shadowed bindings cannot verify this route

#### Scenario: The subclass registration is available only in JS

- **WHEN** the component decorator alone registers `x-b`, the anonymous class is assigned to Base, and a private alias initializes its styles after declaration
- **THEN** the tag and inherited attribute `appearance` are available without a tag map, consumer registration or manifest and the field retains its declaring Base location
- **AND** assignments through the alias to a prototype constructor or property metadata, including a nested mutation inside a styles initializer, cannot establish this identity

### Requirement: Receiver-specific event evidence

Discovery SHALL retain explicit event type documentation as presentation evidence distinct from the default event shape. It SHALL associate inferred dispatches only with the instance that issues them.

#### Scenario: An instance forwards a notification to another object

- **WHEN** a method calls `other.dispatchEvent`, a nested class emits its own event, or a static method dispatches on the constructor
- **THEN** none of these calls contributes its name, type, documentation or source range to the enclosing component instance
- **AND** supported instance dispatches and explicit class documentation remain available

#### Scenario: An installed anonymous class supplies evidence to multiple strategies

- **WHEN** a verified local class variable has a DOM registration or an observed attribute with a public accessor in addition to Lit property metadata
- **THEN** its verified variable name identifies the same declaring owner for every participating strategy
- **AND** reading an installed property map in a static block cannot hide an otherwise valid binding
- **AND** an unverified mutation in a static initializer or block must not leave the old mapping confirmed
