## ADDED Requirements

### Requirement: Reproducible editor profile checks

The repository SHALL exercise rule selection in the public CLI and configured editor with the pinned SDK and no analyzer plugin installed.

#### Scenario: Configuration is the only changed input

- **WHEN** a public fixture uses inherited strict rules and an explicit override and a test changes or clears the profile without changing the source
- **THEN** automated checks exercise the configured project in a real Extension Development Host and compare findings with CLI behavior
- **AND** an installed VSIX demonstrates selection of a project rule override without a workspace copy of the analyzer
- **AND** automated controls cover repeated edits, replacement arrays, invalid profiles and independent projects
