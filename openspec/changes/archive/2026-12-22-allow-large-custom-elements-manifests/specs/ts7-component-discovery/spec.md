## ADDED Requirements

### Requirement: Independent manifest byte accounting

Discovery SHALL apply independent manifest budgets of 32 MiB per file and 128 MiB per recovery context or editor preload lease. Readers SHALL check the open descriptor against the lower of the file limit and remaining budget before allocating or parsing. Existing package boundaries, access checks, freshness and evidence precedence SHALL apply.

#### Scenario: An advertised manifest exceeds the manifest budget

- **WHEN** a single manifest or the next manifest in the read context exceeds the applicable byte limit
- **THEN** the reader withholds its manifest evidence and continues to use independently verified implementation facts
- **AND** reaching the manifest limit does not reduce the supplemental implementation budget

#### Scenario: A valid published manifest exceeds the supplemental limit

- **WHEN** package metadata or configuration identifies a supported local CEM larger than the supplemental byte limits
- **THEN** recovery can use applicable facts from that manifest and the manifest bytes do not reduce the remaining supplemental implementation budget
- **AND** replacing that file invalidates its prior facts even when both manifests exceed the supplemental per-file limit

#### Scenario: The manifest is unavailable or conflicts with implementation

- **WHEN** a large CEM is malformed, denied, outside the resolved package or contradicted by verified JavaScript
- **THEN** it cannot supply the rejected fact and independent verified facts remain available
