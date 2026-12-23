## ADDED Requirements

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
