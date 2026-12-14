## MODIFIED Requirements

### Requirement: Canonical Lit template identity

Unless explicitly configured, Lit HTML templates SHALL be recognized by resolving the tag symbol to the canonical `html` declaration from `lit-html` or its static wrapper from `lit-html/static.js`, including direct imports, renamed imports, namespace accesses, and re-export chains. A matching local name alone MUST NOT identify a Lit template. Static values MUST NOT be executed. Only proven static element names may be substituted.

#### Scenario: Renamed direct import

- **WHEN** a source imports `html` from `lit` as `h` and uses `` h`<counter-element></counter-element>` ``
- **THEN** the template is recognized through its resolved canonical tag identity

#### Scenario: Namespace and re-export access

- **WHEN** a source uses a namespace-accessed `html` export or imports `html` through one or more renamed re-exports
- **THEN** the template resolves to the same canonical Lit tag identity

#### Scenario: Unrelated local html function

- **WHEN** a source declares an unrelated local function named `html` and uses it as a template tag without an explicit match
- **THEN** the tagged template is not classified as Lit HTML

#### Scenario: Static tag without static substitutions

- **WHEN** a source imports `html` from `lit-html/static.js` or `lit/static-html.js` and all interpolations are proven to be ordinary dynamic values
- **THEN** the tagged template is recognized and supported expression-only bindings are analyzed normally

#### Scenario: Static value may affect markup

- **WHEN** a static Lit template contains `unsafeStatic`, a `literal` outside the supported element-name case or another possible `StaticValue` without a proven element name
- **THEN** the unproven value stays opaque and affected semantic regions are marked incomplete

#### Scenario: Static value changes dependent markup

- **WHEN** an uncertain static expression can change comment, raw-text, or element boundaries around a supported binding
- **THEN** semantic verdicts are suppressed throughout that template document, while independently extracted nested Lit templates remain analyzable

### Requirement: Virtual HTML and expression identity

Each recognized HTML template SHALL produce virtual HTML in which every interpolation has a collision-resistant identity linked to its original expression range. Property names and their source ranges SHALL retain original casing, and nested Lit templates SHALL remain independently analyzable.

#### Scenario: Multiple interpolations

- **WHEN** a template contains several interpolations in supported markup positions
- **THEN** each virtual marker maps to the correct expression by index and source range without duplicate or shifted identities

#### Scenario: Case-sensitive property binding

- **WHEN** a template contains `.itemCount=${value}`
- **THEN** the property part retains the name `itemCount` and the exact original name range

#### Scenario: Nested Lit template

- **WHEN** an outer Lit template interpolation contains another Lit template
- **THEN** the outer document treats it as an expression and the nested template has its own virtual document and mappings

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
- **AND** there is no proof that the interpolation supplies a supported element name
- **THEN** the core reports `static-value-uncertainty`, suppresses dependent verdicts in the affected document and still analyzes independent nested templates

## ADDED Requirements

### Requirement: Explicit template language selection

The core SHALL accept optional lists of exact, case-sensitive simple and dotted tag names for HTML and CSS. An explicit match SHALL select the language before canonical discovery. Unmatched tags SHALL retain automatic recognition. The same spelling configured for both languages MUST be rejected before analysis.

#### Scenario: Explicit wrapper or namespace

- **WHEN** a caller configures `view` for HTML and `theme.sheet` for CSS
- **THEN** those uses produce the chosen documents even without Lit symbol evidence
- **AND** `View`, `other.view`, `sheet` and unrelated local `html` and `css` remain unrecognized unless independently matched

#### Scenario: Explicit choice overrides the import

- **WHEN** the local name of an imported Lit HTML tag is configured for CSS
- **THEN** it produces only a CSS document and no HTML binding verdicts
- **AND** other aliases still follow their canonical symbols and an HTML selection for canonical static HTML retains its static safety checks

#### Scenario: Conflicting options or separate sessions

- **WHEN** a spelling appears in both lists in one session
- **THEN** session creation fails with an actionable configuration error
- **AND** independent sessions with different valid choices never share a conflicting interpretation

### Requirement: CSS documents and style regions

The core SHALL expose immutable, host-safe CSS documents for canonical Lit `css` tags, explicitly configured CSS tags and reliably delimited HTML `style` bodies. Each document SHALL retain file identity, original source extent, virtual text, issues and bidirectional UTF-16 mappings. Template expressions SHALL remain opaque. CSS content MUST NOT produce HTML binding verdicts.

#### Scenario: CSS identity and substitutions

- **WHEN** an import, rename, namespace access or re-export resolves to Lit's canonical CSS tag
- **THEN** the document preserves cooked CSS and separate source identities for adjacent, multiline, percentage, property-name and value interpolations
- **AND** a nested tagged template is independently available without evaluating its enclosing expression or claiming that Lit accepts its runtime value

#### Scenario: Delimited style bodies

- **WHEN** HTML includes multiple closed `<style>` elements, including a nested element, mixed-case delimiters, attributes and a false `</stylex>` suffix
- **THEN** each supported CSS body excludes its tags, maps to the original source through the enclosing HTML document and retains its own interpolation offsets
- **AND** subsequent HTML bindings retain their case and ranges

#### Scenario: Excluded and incomplete regions

- **WHEN** style-like text occurs in a comment, script, textarea or attribute, including `style="..."`, or an element declares a non-CSS style language
- **THEN** it contributes no CSS region

#### Scenario: An incomplete region stays read-only

- **WHEN** a style boundary is missing or uncertain or a cooked segment is unavailable
- **THEN** analysis reports the uncertainty, preserves reliable independent documents and offers no edits through the uncertain region

### Requirement: Proven static element names

The core SHALL recognize a complete element name supplied by an unambiguous canonical Lit `literal` with no substitutions, directly or through a single immutable local binding, in a canonical static HTML template. It SHALL preserve the interpolation's source identity and all dynamic expression indexes. Arbitrary static text, code execution and guessed receiver values MUST remain unsupported.

#### Scenario: Static custom element with a dynamic binding

- **WHEN** matching opening and closing names use the same proven `literal` for `counter-element` with `.count=${'bad'}` between the opening name and its closing angle bracket
- **THEN** analysis checks the original expression against that component and reports the error on exactly `count`
- **AND** the name substitutions are protected regions, produce no child bindings and leave member features mapped to the original source

#### Scenario: A proven name uses the same member metadata as a directly written tag

- **WHEN** a proven static name and a directly written tag identify the same component with property `readOnly` and explicit attribute `is-read-only`
- **THEN** both forms resolve `.readOnly` and `?is-read-only` to the same member and produce equivalent binding verdicts at their respective source ranges
- **AND** neither form introduces a default `readonly` alias for that property

#### Scenario: Ambiguous or unsafe name

- **WHEN** the name depends on a mutable binding, a receiver such as `this.fieldTag` with multiple possible subclasses, an unsafe value, a string alone, a lookalike tag, malformed markup or mismatched names
- **THEN** the affected document reports incomplete analysis and supplies no speculative property verdict, feature or edit
- **AND** independent nested documents remain analyzable

#### Scenario: Only the supplying declaration changes

- **WHEN** an unsaved edit changes only the initializer supplying the name while the consuming template and offsets stay identical
- **THEN** analysis uses the new proof or marks the document uncertain, without reusing stale targets or ranges

### Requirement: Safe reverse mapping of template edits

The core SHALL project supported virtual edits onto exact original UTF-16 ranges for the current document and analysis revision. A batch SHALL either return non-overlapping source edits or reject the entire batch with a reason. Applied edits MUST preserve original expression text, order, nesting and delimiters. Mapping MUST NOT apply edits to files.

#### Scenario: Formatting around multiline expressions

- **WHEN** whitespace edits on both sides of multiline expressions span separate exact segments of an HTML, CSS or embedded style document with CRLF, astral text and escapes
- **THEN** applying the mapped edits preserves every expression and untouched raw segment byte for byte
- **AND** reanalysis maps each expression and subsequent binding to its new correct source coordinates

#### Scenario: Local correction and nested document

- **WHEN** a fix replaces only a static property name inside a nested HTML template or an exact CSS token in a style body
- **THEN** the source replacement covers only the requested token, preserving modifiers, surrounding delimiters, sibling expressions and the outer template

#### Scenario: Unsafe or conflicting edit

- **WHEN** any edit crosses an interpolation, projected name or synthetic boundary, splits an escape, CRLF or surrogate pair, overlaps another edit, is out of bounds or could change template delimiters or interpolation syntax
- **THEN** no edit in the batch is returned, including otherwise valid siblings

#### Scenario: Analyzing another file preserves a current edit

- **WHEN** a session analyzes file A and then file B without changing the project, snapshot or registry generation
- **AND** the caller submits a safe virtual edit with A's result and one of its documents
- **THEN** the core projects the edit using A's mapping and returns only the corresponding source range in A

#### Scenario: Enrichment in another file invalidates an earlier edit

- **WHEN** analyzing B advances the registry generation through enrichment after A was analyzed in the same snapshot
- **THEN** projecting a batch with A's earlier result returns no edits even if A's text and ranges are unchanged

#### Scenario: Stale or foreign document

- **WHEN** the project, file, snapshot, generation or document identity no longer matches the captured analysis or cancellation is observed
- **THEN** no stale or partial source edits are published
