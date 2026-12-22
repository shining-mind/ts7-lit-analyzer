# css-intelligence Specification

## Purpose

Provide source-mapped CSS and SCSS intelligence in Lit and component-aware shadow part support in stylesheets.

## Requirements

### Requirement: Mapped stylesheet intelligence

The core SHALL provide CSS and SCSS service results for supported template documents. Results SHALL identify original UTF-16 ranges. The core MUST NOT return service output inside an interpolation or an edit that crosses protected text or changes a template boundary.

#### Scenario: Literal colors and incomplete declarations

- **WHEN** a template contains CSS colors and a partially typed property alongside substitutions
- **THEN** completion, hover and color results use static source spans and color presentations replace the original literal safely
- **AND** requests inside the JavaScript expression remain with the host language

#### Scenario: CSS diagnostics on all eligible lines

- **WHEN** independent CSS errors occur in a one-line template, on the first or last line of a long template, or inside a closed style region
- **THEN** `no-invalid-css` reports mapped findings at the resolved severity
- **AND** an opaque interpolation cannot itself produce an invalid-CSS verdict or suppress an independent finding

#### Scenario: Local HTML suppression

- **WHEN** a style body is in an HTML subtree suppressed by `@ts-ignore`
- **THEN** the style findings are suppressed by the common rule reporter and editor features remain available
- **AND** neighboring styles and independently extracted CSS templates retain their findings

### Requirement: Component stylesheet metadata

The core SHALL use the current registry for custom-element selectors, custom properties and shadow parts. Definitions SHALL use source-backed evidence or a local CSS variable declaration.

#### Scenario: Select a custom element

- **WHEN** a CSS type selector names a known custom element with a source-backed declaration
- **THEN** completion proposes its tag, hover shows available component documentation and definition points to the declaring identifier or named tag documentation

#### Scenario: Resolve a custom property

- **WHEN** a `var()` reference names a documented custom property
- **THEN** completion and hover expose current matching metadata and definition links to available source-backed documentation
- **AND** completion includes local variables, variables documented by already enriched components and available manifest variable names, with receiver documentation preferred when available
- **AND** a local declaration found by the language service takes precedence for definition
- **AND** unresolved or ambiguous cross-component evidence produces no speculative definition

#### Scenario: Metadata changes without an HTML consumer

- **WHEN** a registered component in another project source documents a CSS property or part and the style has an explicit receiver but no HTML element mentions it
- **THEN** eager and lazy analysis use its available documentation
- **AND** replacing that documentation updates subsequent results without changes to the stylesheet text

### Requirement: Documented part names

A complete static part name on a unique custom-element receiver SHALL be eligible for a documentation mismatch when the receiver has collected, nonempty CSS part metadata. The finding SHALL describe the documentation and MUST NOT claim that the part is missing at runtime.

#### Scenario: A part has an explicit receiver

- **WHEN** completion is requested at an unfinished `x-card::part(` or `x-card.primary::part(`
- **THEN** known part names for `x-card` are proposed and unrelated component parts are excluded
- **AND** only a finished static name absent from the known documentation is eligible for a finding

#### Scenario: Opaque or ambiguous receiver

- **WHEN** an apparent part name occurs within a comment, string, interpolated selector, unresolved receiver or ambiguous registration, or `x-card` is only an ancestor in `x-card .child::part(label)`
- **THEN** analysis returns no documentation mismatch and offers no receiver-specific replacement

#### Scenario: Separate stylesheet findings and configuration

- **WHEN** a supported standalone CSS or SCSS tab uses a documented or undocumented part
- **THEN** the Lit provider offers metadata completions and reports only documentation mismatches as `no-undocumented-css-part`, at warning by default
- **AND** normal stylesheet services remain available
- **AND** a live project's `no-invalid-css` profile controls the part check's severity or muting without disabling suggestions
- **AND** embedded style findings use `no-invalid-css` and participate in its shared diagnostic policy

### Requirement: Stylesheet variables without project admission

A standalone custom property query SHALL use available documentation from the nearest saved `custom-elements.json` within the stylesheet's workspace and configured project boundary, together with already enriched project metadata if available. A variable name alone MUST NOT initiate Native Preview project admission or trigger component enrichment.

#### Scenario: An unopened registry and no explicit receiver

- **WHEN** a CSS-only window contains `:root { color: var(--` and a project manifest documents `--accent`
- **THEN** completion offers `--accent` without loading a TypeScript project
- **AND** manifest entries do not authorize a `::part` check

### Requirement: Stylesheet queries during manifest preload

An initial markup query SHALL honor the same configured language selection as accepted queries. Preloaded CSS documentation MUST NOT authorize analysis, part diagnostics or source navigation.

#### Scenario: An HTML tag is configured for SCSS

- **WHEN** a canonical HTML alias is configured for SCSS and a manifest advertises an element matching text inside that template
- **THEN** the initial provider cannot offer an HTML candidate there
- **AND** stylesheet results wait for the current accepted project

#### Scenario: Documentation supplements a discovered receiver

- **WHEN** the current manifest contributes a custom property for the same discovered class and package
- **THEN** completion can offer that name once with discovery documentation preferred
- **AND** unrelated or stale contributions cannot supply that suggestion and no manifest location becomes a definition
