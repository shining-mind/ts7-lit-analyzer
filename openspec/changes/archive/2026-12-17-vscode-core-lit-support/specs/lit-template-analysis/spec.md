# Spec Delta

## ADDED Requirements

### Requirement: Source-aware markup feature results

Core SHALL return serializable completion, hover and definition data for supported HTML positions. It SHALL preserve the property-only entry points, use the same current binding evidence as diagnostics and keep editor APIs out of core. Every result SHALL identify the appropriate original UTF-16 range and remain subject to cancellation and final view validation.

#### Scenario: An unfinished name has surrounding markup

- **WHEN** completion is requested at a partial tag or binding in an unfinished start tag with CRLF, escaped text, astral characters and adjacent expressions
- **THEN** each item supplies its kind, label, insert text and exact replacement range, excluding the existing modifier and surrounding delimiters
- **AND** accepting the item preserves the original raw text outside that range, including any expression and closing quote

#### Scenario: Unsafe or unrelated position

- **WHEN** the cursor is in a comment, CSS, an interpolation, uncertain static markup or a token that cannot be mapped safely
- **THEN** the feature supplies no speculative replacement or target
- **AND** an independently recognized nested document still works and cancellation or supersession rejects even a cached or empty answer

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
