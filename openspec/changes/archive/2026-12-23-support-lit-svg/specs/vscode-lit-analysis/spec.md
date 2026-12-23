## ADDED Requirements

### Requirement: SVG in the installed editor

The extension SHALL highlight inline and tagged SVG before activation and use current core results for semantic features.

#### Scenario: Packaged lexical scopes

- **WHEN** the installed extension tokenizes inline and nested tagged SVG in TS, TSX, JS and JSX
- **THEN** tags and attributes have markup scopes, expressions retain their host scopes and closing delimiters restore the enclosing language
- **AND** opening and closing `path` names in a tagged fragment have no invalid tag scope even without an explicit `<svg>` in that fragment
- **AND** lexical matches alone confer no semantic eligibility

#### Scenario: Using the editor

- **WHEN** a user edits an SVG fragment in a configured project
- **THEN** accepting a tag or attribute suggestion replaces only the intended name, hover and navigation use SVG declarations where available and Problems reflects current invalid bindings and misspelled tags
