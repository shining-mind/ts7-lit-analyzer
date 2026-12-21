## ADDED Requirements

### Requirement: Static template edits in component methods

For a supplied project, discovery SHALL reuse the verified registration index and recovered dependency facts across a proven static tag or event edit inside a method returning a tagged template, including with unchanged substitutions and a global tag map. It MUST preserve canonical semantics and evidence ranges.

#### Scenario: An edit shifts later declarations

- **WHEN** a user inserts or removes characters in a static tag or event in such a method, changing the offsets of a following registration and declaration
- **THEN** the successor agrees with fresh discovery, including UTF-16 declaration, identifier, registration and navigation ranges
- **AND** unrelated enriched dependency records retain identity without a full indexing pass or reparsing unchanged packaged JS
- **AND** the previous view retains its original ranges

#### Scenario: A second input or the program changes

- **WHEN** an edit also changes registration logic, expressions, global declarations, imports, resolution, configuration, membership or supplemental metadata
- **THEN** discovery invalidates affected facts or falls back to fresh discovery and exposes only validated current results
- **AND** cancellation cannot publish partial evidence
