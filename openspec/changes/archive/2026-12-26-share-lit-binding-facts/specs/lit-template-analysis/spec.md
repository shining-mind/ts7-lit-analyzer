# Spec Delta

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

## ADDED Requirements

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
