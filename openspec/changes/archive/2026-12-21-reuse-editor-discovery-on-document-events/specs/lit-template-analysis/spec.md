## ADDED Requirements

### Requirement: Current name queries within a prepared editor batch

A prepared server batch SHALL answer eligible name queries from its current markup and stable generation during checking, using the ordinary completion semantics. A response MUST NOT expose a pending result, a document, a semantic handle or an edit capability, publish a cache entry, start another batch or enrich the registry. Cancellation and supersession MUST preserve atomic batch publication.

#### Scenario: Requests before and after preparation

- **WHEN** a caller requests available names before a verified local batch has prepared its markup and another caller joins while its rule pass is delayed
- **THEN** each live caller can receive the same names, metadata and replacement spans before the rule pass finishes
- **AND** a cancelled request cannot affect another caller or change the current analysis or eligibility of edit projections
- **AND** if the lease or generation changes, pending answers are discarded

#### Scenario: A batch is superseded after name delivery

- **WHEN** a prepared name has been delivered and the batch fails or a later input overtakes its rule pass
- **THEN** pending template results and cache entries remain unpublished and future queries cannot read the failed preparation
- **AND** the batch retains outstanding reads on the captured lease until settlement
