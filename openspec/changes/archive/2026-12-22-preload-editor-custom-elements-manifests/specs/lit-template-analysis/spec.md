## MODIFIED Requirements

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
- **AND** a documented event has one choice for the component class selected for the element unless current evidence or the active unknown-event check rejects it, and every eligible prepared query agrees with the settled list on that generation

#### Scenario: An accepted documentation response races with a manifest change

- **WHEN** a completion or hover includes manifest documentation and its artifact changes before delivery
- **THEN** the stale description and names are withheld whether the response comes from prepared or accepted results
- **AND** verified results can be delivered using the same semantic snapshot

#### Scenario: A barrel component has only been indexed

- **WHEN** a tag hover requests a documented component whose barrel association has yet to be verified
- **THEN** the query may obtain evidence for that component without enriching unrelated tags
- **AND** the first hover can show prose from the matching manifest class
- **AND** tag completion can list the indexed name while its optional description awaits that evidence

## ADDED Requirements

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
