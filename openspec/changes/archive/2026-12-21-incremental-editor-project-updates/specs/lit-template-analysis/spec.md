## ADDED Requirements

### Requirement: Independent prepared binding queries

A prepared server batch SHALL distinguish work required by the requested receiver from unrelated semantic demands. It MAY use the currently verified generation for a waiting binding name request before starting unrelated enrichment. The query MUST use current markup and current checker semantics, complete on the captured generation and leave publication, enrichment and cancellation ownership with the original batch.

#### Scenario: Two receivers have independent demand

- **WHEN** the current view already supplies one receiver and another needs enrichment
- **THEN** a waiting binding query for the available receiver can return the same items, types and ranges as the subsequent full result before enrichment
- **AND** no pending query can start another enrichment, return names for the missing receiver or expose a value, a tag list subject to change or an unverified type
- **AND** any started reads drain on the original lease before enrichment or retirement and a superseded generation cannot answer

### Requirement: Demand for declaration checks

Lazy template analysis SHALL request declaration configuration evidence only when the enabled rules and the current source syntax allow a local configuration. The framework strategy owns this syntax check. A candidate does not prove a binding. Actual configuration, inheritance, owner and checker semantics remain authoritative.

#### Scenario: An event listener is the only at sign

- **WHEN** a component renders another component using an event and contains no member configuration syntax
- **THEN** the event can require metadata from its receiver without requiring semantic collection of the enclosing class
- **AND** strings, comments and template text that resemble compiler helpers or static property names cannot independently cause that collection
- **AND** an edit moving a later method of the unrequested class incurs no checker order request for that class

#### Scenario: A real declaration also needs analysis

- **WHEN** a field decorator, supported compiled decorator or static property map can provide local configuration
- **THEN** lazy diagnostics on the file agree with eager diagnostics even with no consumer of the class in the template
- **AND** requiring the same class from another consumer, or introducing or removing configuration, still gives the current checker result and declaration ranges
