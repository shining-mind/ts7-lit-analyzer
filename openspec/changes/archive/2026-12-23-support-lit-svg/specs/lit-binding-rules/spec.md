## ADDED Requirements

### Requirement: SVG target selection

The core SHALL check SVG names and writes using the current snapshot's global SVG element map, SVG attributes and the existing rule policy in both hosts.

#### Scenario: Strict names and collisions

- **WHEN** strict analysis encounters valid SVG geometry, a misspelled `circel`, HTML and SVG anchors and an HTML `circle`
- **THEN** only the misspelled and out-of-namespace tags receive unknown-element diagnostics on their names
- **AND** the two anchors use distinct property types even in one document, and HTML component registrations remain scoped to HTML

#### Scenario: Invalid writes and incomplete evidence

- **WHEN** SVG has a misspelled attribute, an incompatible property write or a non-callable listener
- **THEN** applicable rules report the original binding names without modifiers
- **AND** absent DOM types leave dependent type checks incomplete without speculative unknown-name errors
