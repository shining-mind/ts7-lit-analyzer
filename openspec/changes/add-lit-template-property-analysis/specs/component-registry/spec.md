# Spec Delta

## MODIFIED Requirements

### Requirement: Registry operation cancellation

Registry analysis, query, scope, enrichment, update, and overlay removal operations SHALL forward optional cancellation signals to discovery. Cancelled operations MUST NOT replace the current view. For scope changes and overlay updates or removals, the registry SHALL honor discovery's commit decision. A signal received after commit MUST NOT suppress the committed view or cause an abort rejection.

#### Scenario: Cancelled collection

- **WHEN** a registry collection is cancelled while engine analysis is in flight
- **THEN** the operation rejects and the previous registry view remains current

#### Scenario: Cancelled semantic query

- **WHEN** a registry semantic query is cancelled
- **THEN** the rejection is propagated without constructing a parallel type answer in the core

#### Scenario: Discovery cancels before commit

- **WHEN** discovery rejects a scope change, overlay update, or removal because the signal was aborted before commit
- **THEN** the registry propagates the abort reason and keeps the previous view, generation, and overlay provenance

#### Scenario: Cancellation after mutation commit

- **WHEN** the signal is aborted after discovery commits a scope change, overlay update, or removal but before the registry returns its result
- **THEN** the registry returns the committed view and, without an intervening mutation, the current view and a subsequent collection agree on snapshot, generation, and overlay provenance
