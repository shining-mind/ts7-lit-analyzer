# lit-template-analysis Specification

## Purpose

Provides host-independent Lit template extraction, source mapping, focused expression-only binding diagnostics, and host-neutral property feature results using registry metadata and real TypeScript 7 semantics from one project and snapshot.

## Requirements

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

#### Scenario: Imported non-root project source

- **WHEN** a host requests analysis for an open local source included in the project through an import but absent from the configured root-file list, including a source outside `currentDirectory` but inside the program's `rootDir`
- **THEN** its membership is established through the current TypeScript program before lazy scope expansion, while excluded, nonexistent, dependency, and unrelated external files are rejected

#### Scenario: Consistent full-project admission

- **WHEN** membership is checked before or after another lazy scope is analyzed
- **THEN** synchronous filtering, asynchronous validation, and direct extraction agree through the full current project, rejected requests leave scope unchanged, and the first lazy request reuses its validated snapshot

#### Scenario: Program-complete source admission

- **WHEN** membership is checked for an imported or triple-slash-referenced file before or after lazy initialization
- **THEN** an initialized program provides the same complete source set to synchronous and asynchronous queries, an uninitialized synchronous query reports unknown rather than false exclusion, and cold validation and extraction reuse one initial program without publishing rejected scope

#### Scenario: Cold lazy overlay invalidation

- **WHEN** an overlay is added, changed, or removed after cold lazy validation but before the first scope is published, including while asynchronous validation is still running
- **THEN** the committed change invalidates both the initial program and its source-file set, subsequent extraction and membership use the current overlay, a stale validation cannot republish its source-file set, and each unused initial snapshot is disposed once after its users finish

#### Scenario: Concurrent cold lazy scope ownership

- **WHEN** two requests race to publish the first lazy scope, or validation is still reading the initial program while scope construction begins
- **THEN** initial scope construction is serialized, an overlapping reader retains its own snapshot while the graph uses an independent snapshot when necessary, no request disposes another request's published snapshot, and subsequent extraction and update remain usable with each snapshot disposed once

#### Scenario: Cancelled cold lazy mutation

- **WHEN** a cold overlay addition, replacement, or removal is cancelled before commit, or asynchronous validation is cancelled before publishing its source-file set
- **THEN** the previous overlay and membership state remain observable, the operation rejects, and a later extraction uses the previous content without a stale cache publication

#### Scenario: Pending overlay before initial template extraction

- **WHEN** the first template extraction starts while a previously requested overlay change is pending
- **THEN** extraction and subsequent reads use the committed content and import membership, including configured virtual or filesystem content after removal

#### Scenario: Scope loses its only import

- **WHEN** replacing or removing an overlay makes a previously scoped file unreachable from the configured project
- **THEN** the session drops that file from scope, rejects analysis of the excluded file, and can analyze it again after an import restores membership

#### Scenario: Explicit discovery root remains excluded from template analysis

- **WHEN** a caller explicitly configures a dependency entrypoint for standalone discovery and then requests its templates
- **THEN** template extraction and analysis reject the dependency without losing its public component metadata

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

### Requirement: Explicit template language selection

The core SHALL accept optional lists of exact, case-sensitive simple and dotted tag names for HTML, CSS and SCSS. An explicit match SHALL select the language before canonical discovery. Unmatched tags SHALL retain automatic recognition. The same spelling configured for more than one language MUST be rejected before analysis.

#### Scenario: Explicit wrapper or namespace

- **WHEN** a caller configures `view` for HTML and `theme.sheet` for CSS
- **THEN** those uses produce the chosen documents even without Lit symbol evidence
- **AND** `View`, `other.view`, `sheet` and unrelated local `html` and `css` remain unrecognized unless independently matched

#### Scenario: Explicit choice overrides the import

- **WHEN** the local name of an imported Lit HTML tag is configured for CSS
- **THEN** it produces only a CSS document and no HTML binding verdicts
- **AND** other aliases still follow their canonical symbols and an HTML selection for canonical static HTML retains its static safety checks

#### Scenario: Conflicting options or separate sessions

- **WHEN** a spelling appears in more than one list in one session
- **THEN** session creation fails with an actionable configuration error
- **AND** independent sessions with different valid choices never share a conflicting interpretation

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

### Requirement: CSS documents and style regions

The core SHALL expose immutable, host-safe CSS documents for canonical Lit `css` tags, explicitly configured CSS and SCSS tags and reliably delimited HTML `style` bodies. Each document SHALL retain file identity, original source extent, virtual text, issues and bidirectional UTF-16 mappings. Template expressions SHALL remain opaque. CSS content MUST NOT produce HTML binding verdicts.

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

#### Scenario: An explicitly configured SCSS tag

- **WHEN** an exact `scssTemplateTags` name selects a template
- **THEN** the document uses SCSS and preserves the same map and opacity rules as CSS
- **AND** overlapping explicit HTML, CSS and SCSS assignments are rejected

### Requirement: Bidirectional UTF-16 source mapping

Virtual-document and TypeScript source positions SHALL be related by explicit mappings measured in UTF-16 code units. Mappings SHALL account for raw/cooked differences, escapes, CRLF, Unicode, and interpolation markers rather than assuming a constant offset.

#### Scenario: Escapes and CRLF

- **WHEN** static template text contains escape sequences and CRLF line endings
- **THEN** forward and reverse mappings identify the correct source or enclosing raw range without byte-based or constant-offset conversion

#### Scenario: Unicode source ranges

- **WHEN** static text before a property binding contains non-BMP Unicode characters or escaped UTF-16 surrogates
- **THEN** the property name and expression ranges remain exact in UTF-16 source coordinates

#### Scenario: Escaped property name

- **WHEN** a cooked property name contains an escape such as `.\u0063ount`
- **THEN** the binding retains the decoded name and an enclosing raw source range rather than silently losing semantic evidence

#### Scenario: Position inside an interpolation

- **WHEN** a virtual position belongs to an interpolation marker
- **THEN** the mapping identifies its original `${...}` extent and the nested expression range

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

### Requirement: Host-neutral property feature DTOs

The analyzer SHALL provide serializable property completion, hover, and definition DTOs from registry metadata and current checker semantics, with UTF-16 source ranges and canonical member declaration evidence. Core MUST NOT import VS Code or LSP APIs, register providers, or publish results to a host.

#### Scenario: Property completion

- **WHEN** completion is requested after a dot within a known component's start tag, including an unfinished start tag
- **THEN** available component properties are returned with their names and documentation without duplicating an existing property binding on that same element

#### Scenario: Completion position and element isolation

- **WHEN** another element or template has the same tag and an existing property, or the requested position is inside an ordinary attribute value rather than a property-name suffix
- **THEN** the other element's binding does not hide candidates and no property completion is returned for the unrelated position

#### Scenario: Completion excluded by static uncertainty

- **WHEN** completion is requested in a document whose markup is uncertain because of a static substitution
- **THEN** that document is skipped without hiding completion in independently extracted nested or ordinary templates

#### Scenario: Feature on a diagnostic-ineligible property

- **WHEN** lazy hover or definition targets a collected property name on a mixed binding
- **THEN** the required component is enriched and the feature result uses current member semantics even though type diagnostics remain unsupported

#### Scenario: Property hover

- **WHEN** hover is requested on a collected property name
- **THEN** the result contains its current checker type, documentation when present, and the property-name source range

#### Scenario: Property definition

- **WHEN** definition is requested on a collected property name
- **THEN** the result links the original property-name range to the canonical member declaration evidence, including inherited declarations

#### Scenario: Unknown property feature target

- **WHEN** a feature is requested where no component member can be resolved, or its binding belongs to a markup region made unknown by static uncertainty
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

#### Scenario: Expression handle cannot follow a member successor

- **WHEN** an expression and a collected member shared a checker type in an earlier snapshot and that member receives a successor transition
- **THEN** the old expression reference remains snapshot-bound and is rejected rather than acquiring the member's successor semantics

#### Scenario: Repeated expression queries retain bounded references

- **WHEN** the same expression type is queried repeatedly within one snapshot
- **THEN** expression references are interned separately from member references instead of growing the handle store on every query

#### Scenario: Superseded or cancelled feature result

- **WHEN** completion, hover, or definition is cancelled, its document changes while lazy enrichment is awaited, or its analysis result is already cached
- **THEN** the operation rejects instead of returning a stale DTO or a successful empty result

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

### Requirement: Host-independent results after policy migration

The core SHALL preserve the public template analysis and property feature contracts across eager and lazy operation. It MUST NOT expose checker facts, internal policy objects or additional framework selection parameters through host-facing results.

#### Scenario: Same consumer under eager and lazy analysis

- **WHEN** the same admitted consumer binds to a component from a referenced project or a dependency in both modes
- **THEN** equivalent inputs yield the same diagnostic identifiers, severity, type text, issue codes, UTF-16 ranges, hover, definition and completion results without inspecting dependency render bodies

#### Scenario: Corrected binding and overlay removal

- **WHEN** an overlay fixes an invalid binding and is subsequently removed
- **THEN** the diagnostic disappears and returns at its original range on a new snapshot without reusing stale types or changing earlier immutable results

### Requirement: Ordered multi-file template analysis

The core template session SHALL expose `analyzeFiles` for one ordered selection in a single spawned or server-backed project. It SHALL preserve the single-file API and return immutable per-file results in caller order. Only admitted project sources may contribute template results.

#### Scenario: Mixed files and repeated inputs

- **WHEN** a caller requests B, A, B and C, where B and A share a component and C contains no Lit template
- **THEN** the four result positions correspond to B, A, B and C, with one analysis of B and no cross-file mixing of equal source offsets
- **AND** C retains any applicable declaration diagnostics and has empty template collections
- **AND** diagnostics, issues, suppression, HTML and CSS documents and UTF-16 ranges agree with single-file analysis on the same final view

#### Scenario: Empty and single-file calls

- **WHEN** a live caller passes an empty selection
- **THEN** the operation returns an empty list without acquiring a new scope or changing the last published result
- **WHEN** the caller requests a single file through either entry point
- **THEN** both entry points give equivalent results under the same options and project state

#### Scenario: An ineligible file follows a valid consumer

- **WHEN** a dependency or non-member is selected alongside an eligible file, or a request exceeds the admitted server scope
- **THEN** the entire request is rejected before template extraction with no partial scope or template publication
- **AND** a subsequent request for the eligible consumer alone can use public metadata from dependencies and unselected project files without analyzing their templates

### Requirement: One final generation for a bounded batch

The core SHALL bound active file work independently of the selection size and determine the combined lazy component requirements before running rules. Every file SHALL be checked against the same current project, context, snapshot and final generation. A later input MUST NOT invalidate a sibling through internal enrichment or cause an earlier verdict to be relabelled.

#### Scenario: Four consumers require disjoint components

- **WHEN** A, B, C and D each require a different initially unenriched component in one project
- **THEN** all four requirements are satisfied before the first rule pass and each file receives exactly one pass on the same final generation
- **AND** the same guarantee holds through the public session on a Native Preview project in a real Extension Development Host

#### Scenario: The final group introduces a new component

- **WHEN** more inputs than the active file limit refer to a shared component and the last group introduces a distinct component
- **THEN** both preparation and checking respect the limit, shared requirements are deduplicated across groups and unrelated components remain unenriched
- **AND** earlier groups need no second rule pass, even when files finish out of order

#### Scenario: Repeated analysis after an edit

- **WHEN** a caller repeats a batch and then requests the current inputs after one binding changes
- **THEN** each call matches single-file checks on its own final view, including unchanged siblings and files with no findings
- **AND** the edited result reflects the current checker and earlier immutable results keep their original generation

### Requirement: Atomic template batch publication

A successful batch SHALL publish its template results together after final validation. Cancellation, failure or supersession before publication MUST prevent the entire batch from publishing results or pending cache entries. Outstanding reads SHALL retain their original snapshot until settled.

#### Scenario: Successful publication and edit projection

- **WHEN** a batch succeeds with A followed by B
- **THEN** `current()` returns B's result and `projectEdits` accepts otherwise valid projections for either file using its own current document
- **AND** a document from B cannot be projected using A's result

#### Scenario: Another operation overtakes the batch

- **WHEN** an external enrichment replaces the generation on the same snapshot or an update replaces the snapshot during preparation or checking
- **THEN** the batch rejects without adopting the unrelated view, replacing the last template result or publishing any prepared documents
- **AND** a later live request can succeed and stale results remain ineligible for features or edits

#### Scenario: Cancellation or failure with siblings in flight

- **WHEN** one file finishes, another is waiting on the checker and the operation is cancelled or a sibling fails
- **THEN** no partial result becomes observable, no further groups start and disposal waits for outstanding native reads
- **AND** an already cancelled request dispatches no work, including for an empty selection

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

### Requirement: Source-aware markup feature results

Core SHALL return serializable completion, hover and definition data for supported HTML positions. It SHALL preserve property-only entry points, use the same current binding evidence as diagnostics, admit eligible documentation and exclude editor APIs. Only the initial documentation query may use provisional names. Every result SHALL identify the appropriate original UTF-16 range and remain subject to cancellation and final view validation.

#### Scenario: An unfinished name has surrounding markup

- **WHEN** completion is requested at a partial tag or binding in an unfinished start tag with CRLF, escaped text, astral characters and adjacent expressions
- **THEN** each item supplies its kind, label, insert text and exact replacement range, excluding the existing modifier and surrounding delimiters
- **AND** accepting the item preserves the original raw text outside that range, including any expression and closing quote

#### Scenario: Unsafe or unrelated position

- **WHEN** the cursor is in a comment, CSS, an interpolation, uncertain static markup or a token that cannot be mapped safely
- **THEN** the feature supplies no speculative replacement or target
- **AND** an independently recognized nested document still works and cancellation or supersession rejects even a cached or empty answer

#### Scenario: A retained description supplements a verified binding or tag

- **WHEN** a verified binding or tag has no description and the manifest supplies prose for the same uniquely identified declaration
- **THEN** the ordinary query can present that prose without changing the target, type, effective spelling or applicable rules
- **AND** a documented event has one choice for the component class selected for the element independently of the unknown-event rule level, and every eligible prepared query agrees with the settled list on that generation

#### Scenario: An accepted documentation response races with a manifest change

- **WHEN** a completion or hover includes manifest documentation and its artifact changes before delivery
- **THEN** the stale description and names are withheld whether the response comes from prepared or accepted results
- **AND** verified results can be delivered using the same semantic snapshot

#### Scenario: A barrel component has only been indexed

- **WHEN** a tag hover requests a documented component whose barrel association has yet to be verified
- **THEN** the query may obtain evidence for that component without enriching unrelated tags
- **AND** the first hover can show prose from the matching manifest class
- **AND** tag completion can list the indexed name while its optional description awaits that evidence

### Requirement: Rule-independent shared markup targets

Completion, hover and definition SHALL consume the same current native and component target evidence as diagnostics while applying their own eligibility and presentation rules. Rule levels, suppression and unavailable write or conversion evidence MUST NOT displace an independently eligible name or declaration.

#### Scenario: An inherited alias is queried with its rule disabled

- **WHEN** an inherited alias maps to a backing member and `no-unknown-attribute` is enabled, disabled or suppressed
- **THEN** diagnostics follow that policy while hover and definition retain the same effective alias and declaring member
- **AND** completion offers only the currently eligible spelling and a stale alias is not revived through documentation or a same-name property fallback

#### Scenario: Documented events do not depend on diagnostic policy

- **WHEN** completion and hover query an independently documented event with `no-unknown-event` explicitly enabled and then disabled
- **THEN** the eligible event results, documentation, component origin and original ranges remain equivalent
- **AND** a different event proven absent receives the enabled diagnostic without removing unrelated eligible editor results

#### Scenario: CEM presentation and canonical event diagnostics coexist

- **WHEN** applicable CEM documentation names an event that complete canonical evidence proves absent
- **THEN** eligible completion and hover retain the CEM name and prose while enabled `no-unknown-event` reports that same name
- **AND** disabling the rule suppresses only the diagnostic, leaving the documentation, component origin and original ranges unchanged

#### Scenario: Shared facts remain current after an edit

- **WHEN** an overlay changes an alias, backing declaration or event and markup positions shift
- **THEN** subsequent diagnostics and feature queries use only the successor snapshot and current effective target with remapped original UTF-16 ranges
- **AND** removing the overlay restores the disk-backed answer without reusing stale semantic evidence

### Requirement: Shared member write evidence

Binding rules and markup features SHALL resolve the same backing member and retain its available write type separately from read and display types. A missing or unavailable write target MUST NOT be replaced with a getter, type text or approximate generic substitution.

#### Scenario: An asymmetric accessor is reached through an alias

- **WHEN** an inherited attribute alias maps to a member whose getter and setter types differ
- **THEN** attribute and property checks use the available setter write type from the current checker snapshot
- **AND** hover preserves the getter read type and definition selects the same declaration without claiming that its presentation type is the write type

#### Scenario: Write evidence is unavailable

- **WHEN** the backing member is getter-only, readonly or has no usable setter type
- **THEN** the required write check is incomplete and no getter type is substituted
- **AND** an independently confirmed name, documentation or declaration remains eligible for the appropriate editor feature

#### Scenario: A generic member retains its existing boundary

- **WHEN** shared resolution reaches a generic member whose receiver instantiation is unavailable
- **THEN** the write result remains unavailable under the existing generic receiver contract
- **AND** sharing the target does not introduce new type argument inference or change independent read and navigation evidence

### Requirement: Contextual HTML candidates

Completion SHALL use the current registry, applicable platform metadata and proven binding targets. It SHALL distinguish property, ordinary attribute, boolean toggle and event namespaces, preserve effective names, and avoid reassigning the same binding on one element.

#### Scenario: Tag and member discovery

- **WHEN** an indexed component has no direct import, a writable `displayName` with alias `display-name`, a disabled attribute mapping, a readonly field, a method and a documented event
- **THEN** tag completion includes the known component alongside applicable native tags and property completion offers the writable name
- **AND** ordinary completion offers the alias without inventing default or disabled mappings, toggle completion offers supported boolean attributes, and event completion offers applicable custom and native events
- **AND** readonly fields and methods are excluded from writable suggestions and tag listing does not require enriching every indexed component

#### Scenario: A binding is already present

- **WHEN** an element has a property, an ordinary or toggled attribute and an event assigned before or after the completion position
- **THEN** candidates exclude those assignments, treating ordinary and toggled spellings of the same attribute as one target
- **AND** the name being edited does not suppress itself, case-sensitive property and event names retain their spelling, and assignments on another element do not interfere

#### Scenario: Platform values and named slots

- **WHEN** a static value prefix targets a native enumerated attribute or a direct child's `slot` attribute
- **THEN** the choices come from the receiving element's vocabulary or its direct parent's declared named slots, including inherited slots
- **AND** no default-slot name, unrelated ancestor's slots, arbitrary converter values or mixed-expression replacement is invented

### Requirement: Literal choices for ordinary attributes

For static ordinary attributes core SHALL offer distinct checker-proven string, number and boolean literal choices, following aliases and resolving known enum values. Each choice MUST reproduce the intended member through the proven inbound conversion. A missing or uncertain mapping MUST NOT authorize a candidate.

#### Scenario: Direct unions, aliases and enum members

- **WHEN** `size` accepts `"small" | "large"` through String and `level` accepts `1 | 2` through Number, directly or through aliases
- **THEN** the unfiltered choices are exactly `small` and `large` for size and `1` and `2` for level
- **AND** equivalent string and numeric enums yield the same sets, with duplicate values collapsed and no member names or reverse mappings
- **AND** accepting each choice produces the corresponding typed value

#### Scenario: Presence differs from a textual boolean

- **WHEN** an ordinary component attribute `enabled` maps to a direct or aliased `true | false` through Lit's built-in Boolean converter
- **THEN** only `true` is offered because either spelling would set the property to true
- **AND** a false-only target receives no value choice, while the platform attribute `draggable` offers both `true` and `false`
- **AND** the toggle name `?enabled` remains eligible on the boolean target but its value receives no static suggestions

#### Scenario: Conversion cannot establish the candidate

- **WHEN** a numeric union has only String conversion, the inbound converter is unknown or the attribute value contains an interpolation
- **THEN** core supplies no literal replacement for that position and never executes user code

### Requirement: Faithful static value edits

Core SHALL return source insertion text for each literal, keyword or named slot separately from its display label. Applying the exact edit MUST preserve the surrounding raw source and yield the intended static value after template cooking and HTML decoding. If the mapping, boundaries or decoded value cannot be proven, core MUST omit the candidate.

#### Scenario: Delimiters and escapes inside a value

- **WHEN** a candidate inside single or double quotes contains either quote, a backtick, `${x}`, a backslash, literal `&amp;` or CRLF
- **THEN** accepting it preserves the quotes and all other source outside the replacement and decodes to the original sequence including both line-ending characters
- **AND** no new expression, template delimiter, element or attribute appears and existing expressions retain their text, order and nesting

#### Scenario: Unquoted or unsafe replacement

- **WHEN** an unquoted value can be mapped exactly and the choice contains spaces or equals signs
- **THEN** the edit preserves one unquoted attribute and recovers the whole choice
- **WHEN** the value would be empty without quotes, contains NUL or malformed Unicode, or the edit would split an escape, CRLF or surrogate pair or cross a protected boundary
- **THEN** the unsafe choice is absent and independently safe choices remain available

### Requirement: Typed template inspection

The core SHALL distinguish semantic type evidence, declared spelling and documentation. Hover SHALL preserve the binding modifier and name, applicable type and available documentation. Definition SHALL resolve the declaring symbol with its full range and identifier span. A feature MUST NOT confer write eligibility or alter diagnostics.

#### Scenario: Alias display is bounded

- **WHEN** a property is declared as a short string literal alias or an array of that alias
- **THEN** its signature preserves the declared alias including the array shape and an independent detail supplies the complete distinct literal set
- **AND** expansion stops for recursive, complex or over-budget aliases without displaying an incomplete set as exhaustive

#### Scenario: Target authority

- **WHEN** navigation or hover targets a tag, a property, a mapped attribute, an inherited method or an event
- **THEN** the result uses the current target's provenance and documentation and preserves getter types independently of setter write checks
- **AND** an explicit component event takes precedence over a similarly named platform event, documentation alone does not establish a checker type and a target without verifiable source evidence has no definition

### Requirement: Bounded current analysis for feature queries

A core template session SHALL retain a bounded set of immutable current per-file analyses for feature queries. Reuse requires the same owner, project, context, snapshot, generation, analysis policy and admitted input. Semantic entries MUST NOT transfer through parsed-document reuse or declaration identity.

#### Scenario: Alternating warm files

- **WHEN** A and B have been analyzed together or successively on the same final view and repeated completion, hover and definition alternate between them
- **THEN** neither file runs another template check and equal offsets use only the requested file's data
- **AND** cache hits leave `current()` at the last published analysis and preserve valid edit projection for both files

#### Scenario: Atomic publication and bounded retention

- **WHEN** a batch is cancelled, fails or loses ownership, or a later successful batch exceeds the retention bound
- **THEN** no failed batch entries become usable, previously eligible results survive rejection, and the number of strongly retained current entries stays within the documented bound
- **AND** a miss can reanalyze a still-admitted file without invalidating otherwise valid caller-held results for edit projection

#### Scenario: Same text with different evidence

- **WHEN** enrichment, a changed dependency, a scope or snapshot replacement, or a new connection changes the evidence while consumer text stays identical
- **THEN** earlier semantic results cannot answer the new request and a fresh analysis uses only the final eligible view
- **AND** disposing the session releases its retained entries and a new owner cannot access them even if identifiers repeat

### Requirement: Definitions for documented HTML targets

Core SHALL prefer the current canonical code declaration when available, otherwise return exact matching JSDoc targets in the component hierarchy. It SHALL preserve the property-only API and never use documentation as type evidence.

#### Scenario: Documentation is the only declaration

- **WHEN** a static tag, attribute, toggle or property matches `@tag`/`@tagname`, `@attr`/`@attribute` or `@prop`/`@property` respectively
- **THEN** the matching documented name supplies the target when no named class or effective member declaration is available
- **AND** a static named slot value uses the direct parent's `@slot` only

#### Scenario: Event origin and fallback

- **WHEN** the binding targets a documented event
- **THEN** `@fires` and `@event` on the nearest documenting owner supply all distinct same-priority targets
- **AND** absent documentation, direct `this.dispatchEvent(new …)` calls with a matching literal name provide targets
- **AND** dynamic names, ignored metadata, unrelated receivers and conflicting registrations supply no speculative links

### Requirement: Independent eligibility of recovered HTML features

Core SHALL use confirmed names independently of conversion and write eligibility. It SHALL preserve supported documentation and definitions when a narrower operation lacks evidence. It MUST NOT infer HTML attributes from same-name properties or use CEM type text as a semantic type.

#### Scenario: An alias is known without a converter

- **WHEN** a recovered ordinary attribute `appearance` maps to the inherited property `variant` with a finite declared type and unknown inbound conversion
- **THEN** name completion offers `appearance` once when unassigned and excludes the guessed ordinary name `variant`
- **AND** definition resolves to the declaring field, while literal choices and a toggle candidate are absent

#### Scenario: A conversion can reproduce the intended value

- **WHEN** String conversion is established for an alias mapped to `'compact' | 'wide'`
- **THEN** ordinary attribute value completion offers exactly those two values in an eligible empty literal
- **AND** a recovered Boolean mapping permits toggle completion only with compatible checker evidence

#### Scenario: An attribute and property have different visibility constraints

- **WHEN** an explicit supported public attribute has a readonly backing field
- **THEN** the ordinary name remains available without authorizing property writes
- **AND** metadata cannot expose private or protected members as public property choices

#### Scenario: A field alone supplies no attribute

- **WHEN** the only evidence for a custom name is a declaration property
- **THEN** eligible property features continue to work
- **AND** core offers no component attribute name, hover, definition or value suggestion through that property alone

#### Scenario: Retained JSDoc cannot reactivate a displaced name

- **WHEN** a field still documents `appearance` but current configuration exposes only `variant-name` and there is no independent match
- **THEN** completion offers only the current alias for that field, its hover retains applicable documentation and its definition selects the declaring field
- **AND** the old name supplies no component hover, value choices or definition, including through named JSDoc fallback
- **AND** explicit documentation for an independent attribute with no field still supplies its name, description and named definition

#### Scenario: An unverifiable CEM mapping cannot authorize an edit

- **WHEN** the manifest cannot establish a unique applicable package, module or owner for the alias and no independent evidence confirms it
- **THEN** core withholds ordinary and toggle candidates, value choices, attribute hover and attribute definition for that alias
- **AND** the declared property remains independently available

#### Scenario: Verified default names and explicit spellings

- **WHEN** a consumer requests ordinary completion on an empty tag for a verified implicit or enabled `readOnly`
- **THEN** the only candidate for that field is `readonly` and its definition selects `readOnly`
- **AND** explicit `isReadOnly` replaces that candidate with the exact configured alias, while a declaration-only field without attribute evidence contributes neither name

### Requirement: Opening tag insertion positions

Completion SHALL offer one candidate per applicable native and indexed custom name immediately after a bare opening delimiter in a known HTML text region.

#### Scenario: An empty name before whitespace or template end

- **WHEN** the caret follows `<` before a newline, indentation, a space or the closing template delimiter, at top level or inside a parent
- **THEN** candidates include `div`, `button`, `input` and an indexed `x-card` once each with a zero-width source range at the caret
- **AND** completing a partially typed name replaces the mapped name only and preserves both the delimiter and adjacent source

#### Scenario: Ineligible regions

- **WHEN** the same character occurs inside a comment, CSS, the TypeScript part of an interpolation, an ambiguous static substitution or unrelated TypeScript
- **THEN** no opening tag items are produced and existing binding contexts retain their original semantics
- **AND** an independently recognized nested HTML template inside an interpolation still offers opening names

### Requirement: Component binding completion priority

Core SHALL order applicable event, property, attribute and boolean attribute names by component origin. Own declarations precede inherited declarations, followed by platform names. Each group SHALL be alphabetical and contain only currently eligible items.

#### Scenario: An opening tag mixes inherited and local APIs

- **WHEN** a component declares an event, writable field and Boolean alias, and its base declares alphabetically earlier alternatives
- **THEN** each applicable binding list places local names first, inherited names next and any standard DOM choices last
- **AND** aliases follow their binding evidence and documented or dispatched events retain their origins even when the base shares a file with the component

#### Scenario: A component redeclares a name

- **WHEN** a component event is also available on a base or the platform
- **THEN** the most specific applicable entry appears once with its component details
- **AND** assigned bindings remain excluded, native-only names keep alphabetical order, and tag, slot and literal completions are unchanged

#### Scenario: An alias is configured on a different class from its field

- **WHEN** a subclass supplies a new Boolean alias for an inherited property
- **THEN** the ordinary and Boolean alias rank as local, but the field stays inherited in both complete and completeProperties
- **AND** an inherited binding on a locally redeclared field keeps its inherited priority when the effective mapping still comes from the base

#### Scenario: Evidence occurs at multiple depths

- **WHEN** an event dispatched locally has inherited documentation and a DOM namesake
- **THEN** the single component event takes local priority without changing its documentation or definition

### Requirement: Current name queries within a prepared editor batch

A prepared server batch SHALL answer eligible name queries from its current markup and stable generation during checking, using the ordinary completion semantics. A response MUST NOT expose a pending result, a document, a semantic handle or an edit capability, publish a cache entry, start another batch or enrich the registry. Cancellation and supersession MUST preserve atomic batch publication.

#### Scenario: Requests before and after preparation

- **WHEN** a caller requests available names before a verified local batch has prepared its markup and another caller joins while its rule pass is delayed
- **THEN** each live caller can receive the same names, metadata and replacement spans before the rule pass finishes
- **AND** a cancelled request cannot affect another caller or change the current analysis or eligibility of edit projections
- **AND** if the lease or generation changes, pending answers are discarded

#### Scenario: A batch is superseded after name delivery

- **WHEN** a prepared name has been delivered and the batch fails or a later input overtakes its rule pass
- **THEN** pending template results and cache entries remain unpublished and future queries cannot read the failed preparation
- **AND** the batch retains outstanding reads on the captured lease until settlement

### Requirement: Independent prepared binding queries

A prepared server batch SHALL distinguish work required by the requested receiver from unrelated semantic demands. It MAY use the currently verified generation for a waiting binding name request before starting unrelated enrichment. The query MUST use current markup and current checker semantics, complete on the captured generation and leave publication, enrichment and cancellation ownership with the original batch.

#### Scenario: Two receivers have independent demand

- **WHEN** the current view already supplies one receiver and another needs enrichment
- **THEN** a waiting binding query for the available receiver can return the same items, types and ranges as the subsequent full result before enrichment
- **AND** no pending query can start another enrichment, return names for the missing receiver or expose a value, a tag list subject to change or an unverified type
- **AND** any started reads drain on the original lease before enrichment or retirement and a superseded generation cannot answer

### Requirement: Demand for declaration checks

Lazy template analysis SHALL request declaration configuration evidence only when the enabled rules and the current source syntax allow a local configuration. The framework strategy owns this syntax check. A candidate does not prove a binding. Actual configuration, inheritance, owner and checker semantics remain authoritative.

#### Scenario: An event listener is the only at sign

- **WHEN** a component renders another component using an event and contains no member configuration syntax
- **THEN** the event can require metadata from its receiver without requiring semantic collection of the enclosing class
- **AND** strings, comments and template text that resemble compiler helpers or static property names cannot independently cause that collection
- **AND** an edit moving a later method of the unrequested class incurs no checker order request for that class

#### Scenario: A real declaration also needs analysis

- **WHEN** a field decorator, supported compiled decorator or static property map can provide local configuration
- **THEN** lazy diagnostics on the file agree with eager diagnostics even with no consumer of the class in the template
- **AND** requiring the same class from another consumer, or introducing or removing configuration, still gives the current checker result and declaration ranges

### Requirement: Complete details for optional literal aliases

Hover SHALL expand an exact string literal alias of up to 24 alternatives and 256 characters of unwrapped detail, including when a member is optional. The displayed signature MUST preserve the checker's optionality and array shape. The expansion MUST represent only the named alias and never present a subset as exhaustive.

#### Scenario: An inherited member has fourteen alternatives

- **WHEN** an installed base declares `appearance?: Appearance` with fourteen string alternatives within the display budget and a confirmed attribute
- **THEN** property and known string attribute hovers retain `Appearance | undefined` when the checker includes undefined
- **AND** the detail gives all fourteen distinct literals for Appearance, with line breaks allowed between alternatives
- **AND** literal suggestions and assignment checks retain their original conversion and checker semantics

#### Scenario: Unproven names and unsupported shapes

- **WHEN** a type contains other alternatives, the alias cannot be identified, or its expansion is complex, recursive or above either budget
- **THEN** the signature remains available without a partial or guessed expansion

### Requirement: Component origin of event choices

An applicable declared, inherited or dispatched component event SHALL carry the receiving tag for presentation. Only an event backed by the component SHALL carry this evidence.

#### Scenario: The receiver has inherited and built-in events

- **WHEN** a derived component inherits a documented event and redeclares a DOM name alongside native-only events
- **THEN** the component choices identify the derived tag, the name collision appears once, and the native-only choices carry no component origin
- **AND** ordering, description, applicable type, insertion and replacement are preserved for prepared and settled requests

#### Scenario: Several sources share a spelling

- **WHEN** event documentation at equal priority gives conflicting types or gives no explicit type and no usable dispatch evidence exists
- **THEN** the receiving tag remains available without a fabricated type and navigation retains distinct documented targets of equal priority
- **AND** a verified dispatch type takes precedence over documentation for display

### Requirement: Bounded replacement of a static value

Core SHALL constrain explicit and automatic edits to a single proven value on the current element. Only the directly enclosing component can supply named slot choices.

#### Scenario: Editing a complete or unquoted slot assignment

- **WHEN** a direct child slot or span follows an expression and assigns `slot="tr|ash"`, `slot='tr|ash'` or `slot=tr|>` where the vertical bar marks the caret
- **THEN** accepting `trigger` replaces the whole value and preserves the delimiters, adjacent expressions and surrounding tree when reparsed

#### Scenario: A following quote belongs to something else

- **WHEN** an opening quote has no proven value boundary, including `slot="tr| title="A">` or `slot="tr|><span title="A">`
- **THEN** core refuses the ambiguous replacement for explicit and automatic requests even if the entire range would fit one source mapping

#### Scenario: An empty assignment precedes another attribute

- **WHEN** the caret follows an empty equals sign directly before a tag end or before whitespace and a following attribute, including `trigger=|` followed by a new line and `placement="bottom"` or `modeless`
- **THEN** a verified completion inserts a double-quoted value at the caret and leaves the following attribute untouched, even if the missing value caused a recoverable parse error
- **AND** the same choice between existing quotes inserts only the encoded contents, and an existing unquoted prefix stays unquoted
- **AND** an existing value after whitespace, uncertain mapping, adjacent expression, unrelated parse issue or unprovable boundary cannot authorize this insertion
- **AND** the recovery applies only to the current completion and cannot clear diagnostic or coverage issues or authorize an unrelated edit

#### Scenario: An opening quote precedes a separate attribute line

- **WHEN** a single or double quote follows an ordinary assignment, the caret immediately follows that quote or a static prefix and the next line starts a separate assigned attribute, a known bare sibling or the end of the start tag
- **THEN** a verified completion can replace just the prefix and supply one matching closing quote at the cursor when the private parse proves the boundary
- **AND** an existing closing delimiter, ambiguous multiline content, uncertain source mapping, another syntax error or a mixed expression never permits that repair
- **AND** `trigger="cl|` followed by `placement='bottom-start'">` on a new line already has a closing quote and cannot authorize a repair
- **AND** a slot assignment still requires an existing direct-parent proof, and no other operation can use that preview as valid input

### Requirement: Initial documentation query for markup names

Before the first discovery view commits, core SHALL support a documentation query using the validated consumer source and ordinary Lit template extraction from the first TypeScript `Program`. It MAY return names and prose for a safely mapped token. It MUST use that extraction path and MUST NOT publish template analysis, start enrichment, evaluate substitutions or authorize semantic operations.

#### Scenario: The current program supplies a Lit template before discovery

- **WHEN** the current TypeScript program reflects the open text and the ordinary extractor identifies a Lit template with an unfinished start tag
- **THEN** a query can use that template to identify the tag, ordinary attribute, property or event name and the exact original single-line UTF-16 replacement or hover span, before registration indexing and enrichment
- **AND** assigned names on the same element before and after the cursor are excluded except for the token being edited, with property and event case preserved and ordinary and toggled assignments sharing an attribute key
- **AND** a preceding astral character, CRLF or safely delimited interpolation cannot shift the returned range into a modifier, expression, adjacent binding or delimiter
- **AND** ordinary preparation reuses the extraction result for the same source and TS7 snapshot

#### Scenario: The current program cannot supply a safe context

- **WHEN** the position lies in a comment, CSS, raw text, a value, a substitution, an ordinary string, an untagged literal or a locally declared or shadowed lookalike tag
- **THEN** it receives no preliminary result
- **AND** a missing or superseded program, unresolved Lit tag, substitutions in element names and inexact mappings take the ordinary path

#### Scenario: A documented name cannot establish a semantic operation

- **WHEN** a CEM supplies a field, an attribute, an event and type strings but no checker evidence
- **THEN** the query supplies no toggle, literal, slot value, definition, diagnostic, coverage, semantic type, assignment verdict or projected edit authority
- **AND** subsequent canonical extraction, nested template recognition and on-demand queries retain their existing membership, checker, lease, cancellation and generation requirements

### Requirement: Lit SVG identity and namespace tracking

Core SHALL resolve the canonical Lit SVG tag and preserve SVG and HTML element namespaces and source positions through nested markup and independent template documents.

#### Scenario: Aliased and nested fragments

- **WHEN** a template uses a direct, renamed, namespace or re-exported Lit `svg` tag
- **THEN** its top-level children start in SVG and interpolations keep their exact UTF-16 ranges
- **AND** an unrelated function named `svg`, an untagged string and TypeScript inside expressions receive no SVG semantics

#### Scenario: HTML integration and recovery

- **WHEN** HTML embeds SVG with a `foreignObject` containing HTML and another SVG
- **THEN** each element uses its own namespace, including siblings after each closing tag
- **AND** an unfinished start tag retains the enclosing context for safe completions

### Requirement: SVG editing evidence

Core SHALL offer namespace-specific names, hover and exact verified definition links.

#### Scenario: Partial and completed names

- **WHEN** completing a partial SVG tag or attribute
- **THEN** the replacement preserves adjacent markup, retains names such as `linearGradient` and `viewBox` and excludes existing assignments
- **AND** hover uses SVG evidence and navigation selects the declared interface or corresponding member where available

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
