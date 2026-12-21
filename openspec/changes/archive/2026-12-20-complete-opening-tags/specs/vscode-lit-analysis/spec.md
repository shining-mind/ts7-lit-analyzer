## ADDED Requirements

### Requirement: Current opening tag suggestions during rapid typing

The editor SHALL support explicit completion and automatic opening tag suggestions while typing in recognized HTML. It MUST discard stale results and honor disabled automatic suggestions.

#### Scenario: A prefix overtakes the delimiter request

- **WHEN** typing `<di`, `<bu` or `<x-ca` advances the document while completion for `<` is pending
- **THEN** a current list supports accepting `div`, `button` or `x-card` without manual retriggering or duplicate delimiters
- **AND** acceptance leaves whitespace, other elements and expressions intact

#### Scenario: The editor leaves the pending prefix

- **WHEN** the cursor moves away, the active document changes, the extension stops or the prefix becomes invalid
- **THEN** no late completion replaces text or opens suggestions in the wrong context
