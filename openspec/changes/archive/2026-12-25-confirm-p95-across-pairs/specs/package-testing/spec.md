# Spec Delta

## ADDED Requirements

### Requirement: Independent confirmation of pooled p95 signals

The paired runner SHALL require the same operation and statistic to support a directional timing verdict in both independent series. A pooled p95 signal SHALL require at least 20 measurements per session on each side and at least 75% of the process pairs moving in its direction in each series. Each process pair contributes at most one vote by comparing nearest-rank session p95 values. Ties count toward the denominator only.

#### Scenario: A burst dominates a short series

- **WHEN** a single process raises the pooled p95 in both series of six pairs with seven observations per session and the median remains stable
- **THEN** the pooled changes remain visible and the result is inconclusive

#### Scenario: Independent pairs support a directional change

- **WHEN** the pooled p95 clears both delta filters and five of six eligible pairs agree in both series with a stable median
- **THEN** the runner can confirm that slowdown or improvement subject to the existing noise checks
- **AND** agreement in only four pairs in either series leaves the change inconclusive

#### Scenario: A median change survives sparse tails

- **WHEN** the paired median independently qualifies in the same direction in both series and the pooled tail moves in that direction with insufficient samples
- **THEN** the median verdict stands
- **AND** a median-only signal in one series and a tail-only signal in the other cannot confirm each other
