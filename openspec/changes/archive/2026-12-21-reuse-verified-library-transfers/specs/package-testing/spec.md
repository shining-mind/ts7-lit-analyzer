## ADDED Requirements

### Requirement: Library transfer regression controls

The real editor driver SHALL separate ordinary latency and instrumented work in the A, A+B, edit A sequence.

#### Scenario: Compare resident refresh costs

- **WHEN** serial trials on equivalent setups open A, open B and edit A
- **THEN** they distinguish total and distinct standard library transfers, duplicates, materialized library nodes and binary payload bytes per step from client requests, total traffic, materialized nodes, shared RSS and registry reuse
- **AND** B shows repeatable reductions in duplicates, received bytes and median latency without shifting preload to A or repeated work to the edit, with separate comparisons of A, edit and shared host memory

#### Scenario: The checker can still request DOM and iteration types

- **WHEN** a separate functional fixture uses an ordinary DOM property, Element.textContent with different read and write types, and an iterable binding across a refresh
- **THEN** current diagnostics and provider results agree with the canonical checker and on-demand reads remain available
- **AND** under strict null checks the textContent setter accepts null and rejects a number while hover reports the string read type
- **AND** results after a server restart agree with fresh admission
