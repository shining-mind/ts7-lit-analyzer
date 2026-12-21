## ADDED Requirements

### Requirement: Cold discovery work controls

The repository SHALL compare heavy and small configured projects without changing selected CLI diagnostics, ranges, input count or status.

#### Scenario: One selection in projects with different dependency cost

- **WHEN** the same file is checked with and without a heavy import in a separate configured root
- **THEN** serial trials measure cold latency, source transfers, requests, bytes and materialized nodes separately from memory sampling
- **AND** repeated base and candidate trials of the 29-root one-import control show fewer transferred source trees, fewer materialized nodes and lower cold median latency while the empty-root control keeps identical selection, diagnostic location, file count and exit code
- **AND** checker-backed regression tests compare indexing and invalidation with the full traversal

#### Scenario: Editor controls use the real project

- **WHEN** a user opens A then B and edits A in a real Extension Development Host
- **THEN** a registration in an unopened module remains available and measurements distinguish the first index, successor work and transfers
- **AND** project references, unsaved edits, stale rejection and current diagnostics remain covered
