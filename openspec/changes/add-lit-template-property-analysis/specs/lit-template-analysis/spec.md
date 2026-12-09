# Spec Delta

## Purpose

Provides host-independent Lit template extraction, source mapping, focused expression-only binding diagnostics, and host-neutral property feature results using registry metadata and real TypeScript 7 semantics from one project and snapshot.

## ADDED Requirements

### Requirement: Host-safe tagged-template records

The analyzer SHALL extract tagged templates from a requested project source file into serializable records containing project/snapshot identity, raw and cooked static segments, expression source ranges, and tag references. Records MUST NOT contain live TypeScript handles or require a second TypeScript parser.

#### Scenario: Static and interpolated templates

- **WHEN** a requested file contains static and interpolated tagged templates
- **THEN** their static segments, expression ranges, tag references, and snapshot identity are returned without executing source code

#### Scenario: No live compiler objects

- **WHEN** extracted template records are serialized to JSON and parsed back
- **THEN** all fields survive without TypeScript AST, symbol, checker, program, or snapshot objects

### Requirement: Open project-file analysis boundary

The host SHALL request template analysis only for currently open project-owned source files. Closed project files MAY supply discovery and member semantics, but MUST NOT produce template results. Dependency sources, including `node_modules`, MUST NOT be analysis inputs even when open or explicitly requested. Dependency public APIs SHALL remain available to open consumers.

#### Scenario: Open project source

- **WHEN** a host requests analysis for a tracked open project source file
- **THEN** its Lit templates are extracted and analyzed in the current project and snapshot

#### Scenario: Closed project source

- **WHEN** a project source file is closed or was never opened
- **THEN** no new template extraction or consumer template result is produced for that file, while its component and member semantics remain available to open consumers

#### Scenario: Opened dependency source

- **WHEN** a file in `node_modules` is opened or explicitly supplied for template analysis
- **THEN** the request is rejected without extracting its templates or producing diagnostics, completion, hover, or definition results inside the dependency

#### Scenario: Dependency semantics remain available

- **WHEN** an open project template binds a property declared by a closed project source or third-party dependency
- **THEN** the consumer template uses the current member semantics without analyzing the declaring file's render templates

### Requirement: Canonical Lit template identity

Lit HTML templates SHALL be recognized by resolving the tag symbol to the canonical `html` declaration from `lit-html` or its static wrapper from `lit-html/static.js`, including direct imports, renamed imports, namespace accesses, and re-export chains. A matching local name alone MUST NOT identify a Lit template. Static values MUST NOT be executed or expanded.

#### Scenario: Renamed direct import

- **WHEN** a source imports `html` from `lit` as `h` and uses `` h`<counter-element></counter-element>` ``
- **THEN** the template is recognized through its resolved canonical tag identity

#### Scenario: Namespace and re-export access

- **WHEN** a source uses a namespace-accessed `html` export or imports `html` through one or more renamed re-exports
- **THEN** the template resolves to the same canonical Lit tag identity

#### Scenario: Unrelated local html function

- **WHEN** a source declares an unrelated local function named `html` and uses it as a template tag
- **THEN** the tagged template is not classified as Lit HTML

#### Scenario: Static tag without static substitutions

- **WHEN** a source imports `html` from `lit-html/static.js` or `lit/static-html.js` and all interpolations are proven to be ordinary dynamic values
- **THEN** the tagged template is recognized and supported expression-only bindings are analyzed normally

#### Scenario: Static value may affect markup

- **WHEN** a static Lit template contains a `literal`, `unsafeStatic`, or another expression whose checker type may be `StaticValue`
- **THEN** no static value is expanded, and affected semantic regions are marked incomplete rather than interpreted as ordinary dynamic markers

### Requirement: Virtual HTML and expression identity

Each Lit template SHALL produce virtual HTML in which every interpolation has a collision-resistant identity linked to its original expression range. Property names and their source ranges SHALL retain original casing, and nested Lit templates SHALL remain independently analyzable.

#### Scenario: Multiple interpolations

- **WHEN** a template contains several interpolations in supported markup positions
- **THEN** each virtual marker maps to the correct expression by index and source range without duplicate or shifted identities

#### Scenario: Case-sensitive property binding

- **WHEN** a template contains `.itemCount=${value}`
- **THEN** the property part retains the name `itemCount` and the exact original name range

#### Scenario: Nested Lit template

- **WHEN** an outer Lit template interpolation contains another Lit template
- **THEN** the outer document treats it as an expression and the nested template has its own virtual document and mappings

### Requirement: Bidirectional UTF-16 source mapping

Virtual-document and TypeScript source positions SHALL be related by explicit mappings measured in UTF-16 code units. Mappings SHALL account for raw/cooked differences, escapes, CRLF, Unicode, and interpolation markers rather than assuming a constant offset.

#### Scenario: Escapes and CRLF

- **WHEN** static template text contains escape sequences and CRLF line endings
- **THEN** forward and reverse mappings identify the correct source or enclosing raw range without byte-based or constant-offset conversion

#### Scenario: Unicode source ranges

- **WHEN** static text before a property binding contains non-BMP Unicode characters
- **THEN** the property name and expression ranges remain exact in UTF-16 source coordinates

#### Scenario: Position inside an interpolation

- **WHEN** a virtual position belongs to an interpolation marker
- **THEN** the mapping identifies its original `${...}` extent and the nested expression range

### Requirement: Tolerant expression-only binding extraction

The analyzer SHALL identify elements and expression-only property, boolean-attribute, and event-listener bindings with exact name and expression ranges. Incomplete markup MUST NOT crash analysis or invent a successful semantic result. Other binding kinds MAY remain structural, but MUST NOT receive unsupported semantic verdicts.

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
- **THEN** its structure is retained where reliably known, but no unsupported assignability or callability diagnostic is produced for it

### Requirement: Local checker-backed binding diagnostics

Property and boolean bindings SHALL compare real expression and member types from the current project and snapshot. Event bindings SHALL inspect the real expression type for callability or a callable `handleEvent`. Fixed local checks SHALL use `no-incompatible-type-binding` and `no-noncallable-event-binding` without claiming a configurable rule system. Display text, documentation types, synthetic AST nodes, and approximate assignability MUST NOT replace checker semantics.

#### Scenario: Incompatible property expression

- **WHEN** `counter-element.count` has type `number` and a template binds `.count=${'bad'}`
- **THEN** the result contains `no-incompatible-type-binding` with source and target type text and the exact `count` source range excluding the dot

#### Scenario: Compatible property expression

- **WHEN** the same member is bound to an expression of type `number`
- **THEN** no incompatible-type diagnostic is emitted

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

Unknown components or members, unavailable expression types, incomplete member semantics, and unsupported binding shapes MUST NOT be presented as successful assignability checks. They SHALL produce explicit analysis issues or absent semantic results without fabricating incompatible-type diagnostics.

#### Scenario: Unknown component

- **WHEN** a property binding names a tag absent from the current registry
- **THEN** analysis reports that semantic checking is unavailable and emits no incompatible-type diagnostic

#### Scenario: Unavailable expression type

- **WHEN** the checker cannot supply a usable expression type from the current snapshot
- **THEN** analysis records an issue and does not substitute `any` or a display-text type

#### Scenario: Explicit any

- **WHEN** the checker resolves an explicitly declared `any` source or target type
- **THEN** its checker-provided assignability result is preserved rather than misclassified as an extraction failure

### Requirement: Host-neutral property feature DTOs

The analyzer SHALL provide serializable property completion, hover, and definition DTOs from registry metadata and current checker semantics, with UTF-16 source ranges and canonical member declaration evidence. Core MUST NOT import VS Code or LSP APIs, register providers, or publish results to a host.

#### Scenario: Property completion

- **WHEN** completion is requested after a dot within a known component's start tag
- **THEN** available component properties are returned with their names and documentation without duplicating an existing property binding

#### Scenario: Property hover

- **WHEN** hover is requested on a collected property name
- **THEN** the result contains its current checker type, documentation when present, and the property-name source range

#### Scenario: Property definition

- **WHEN** definition is requested on a collected property name
- **THEN** the result links the original property-name range to the canonical member declaration evidence, including inherited declarations

#### Scenario: Unknown property feature target

- **WHEN** a feature is requested where no component member can be resolved
- **THEN** the corresponding result is absent rather than a fabricated target or type

#### Scenario: Host delivery remains separate

- **WHEN** core returns diagnostics or property feature DTOs
- **THEN** the caller receives host-neutral data without CLI formatting, VS Code provider registration, LSP messages, or native-preview transport claims

### Requirement: Snapshot-scoped template operations

Template operations SHALL accept cancellation and use semantic references from only the current project and snapshot. Cancelled or superseded operations MUST NOT publish results or reuse stale semantic handles. Immutable parsed documents MAY cross snapshot boundaries only when their extraction records and source ranges are unchanged; semantic checks always use the current snapshot.

#### Scenario: Cancelled analysis

- **WHEN** analysis is cancelled before or during checker work
- **THEN** the operation rejects without publishing a result or committing a new current analysis state

#### Scenario: Cross-snapshot semantic input

- **WHEN** an operation receives a semantic reference from another project or snapshot
- **THEN** the reference is rejected instead of being combined with current template or member data

#### Scenario: Compatible template reuse

- **WHEN** a successor snapshot contains an exactly unchanged extraction record, or an edit changes or shifts a template
- **THEN** the unchanged immutable document may be reused, while changed or shifted documents are rebuilt and all semantic checks use current types

### Requirement: Lazy and referenced-project analysis

In lazy mode, template analysis SHALL enrich only components required by the requested analysis before querying their members. Project-reference source redirection SHALL work without generated declarations, and dependency render implementations MUST NOT be analyzed as consumer templates.

#### Scenario: Lazy property query

- **WHEN** a lazy analysis requests a property from an indexed but unenriched component
- **THEN** that component is enriched and unrelated out-of-scope components remain unenriched

#### Scenario: Referenced component property

- **WHEN** a consumer template binds a property declared in a referenced project's source through its configured output import
- **THEN** analysis succeeds without generated declaration output and reflects unsaved referenced-source changes

#### Scenario: Dependency render implementation

- **WHEN** discovery includes a dependency component with its own render templates
- **THEN** those implementation templates are not returned as consumer template-analysis requests
