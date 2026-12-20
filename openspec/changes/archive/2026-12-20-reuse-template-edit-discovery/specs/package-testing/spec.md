## ADDED Requirements

### Requirement: Warm template typing measurement

The project SHALL measure tag and event completion after edits separately from unchanged requests in a real Native Preview Extension Development Host.

#### Scenario: Type and erase in a render method

- **WHEN** a benchmark warms a component using a packaged JS binding, a global tag map and a substitution, then types and deletes tag and event characters
- **THEN** correct completion results, cold and unchanged controls, median, p95 and variability are observable
- **AND** separate instrumentation reports index work, resolution checks, class collection, record identity, supplemental parses, source transfers by kind and client traffic
- **AND** identical series on 9ee2690 and the candidate demonstrate a repeatable reduction for both tags and events measured from edit to a correct result for the current version, excluding stale or empty answers
