## ADDED Requirements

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
