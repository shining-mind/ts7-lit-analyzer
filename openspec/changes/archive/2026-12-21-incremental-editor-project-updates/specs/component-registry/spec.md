## ADDED Requirements

### Requirement: Independent evidence of a committed change

A server registry SHALL make a verified input transition observable with the lease it commits. It SHALL distinguish continuity of observation, unchanged subscription inputs, reusable records and independence of semantic consumers. Each permission MUST be justified separately and expire with its owner.

#### Scenario: An observed edit with a changed API

- **WHEN** a resident replaces the edited source with the correct program version and all other observation inputs remain valid
- **THEN** it can preserve verified dependency data without claiming that other consumers are independent of the change
- **AND** a previous member reference can cross the transition only for a retained, eligible origin and only with a fresh checker handle

#### Scenario: Another revision arrives during retirement or enrichment

- **WHEN** the successor commits and a new observed change arrives before the prior operation finishes retiring its old lease, or enrichment advances a generation on the same program
- **THEN** the committed input identity remains available independently of diagnostic acceptance and enrichment
- **AND** a rejected candidate, retired owner or superseded generation cannot authorize current provider results

#### Scenario: Loss of continuity

- **WHEN** an input is stale, observation was interrupted, an external change is unaccounted for or a caller cannot supply a verified predecessor
- **THEN** the registry synchronizes or reconciles uncertain inputs before publication and never derives a change set from editor version or project identity alone
- **AND** unobserved server clients and CLI execution retain their own independent correctness checks

#### Scenario: A revision changes coordinates without changing lookup keys

- **WHEN** a server revision moves a declaration or changes its members while the ordered declarations, file owners, registered names, aliases and scopes stay the same
- **THEN** the registry can reuse the positions for these keys without rebuilding each lookup table
- **AND** tag, identity and file lookups read the records of the requested generation, including moved ranges
- **AND** a change to any such key or its priority updates the winning declaration and conflict evidence while prior views retain their original answers
