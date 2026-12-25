# Spec Delta

## ADDED Requirements

### Requirement: Reviewable p95 support

The performance review SHALL retain significant pooled p95 deviations for human review and derive confirmation from verified paired observations using the shared timing policy.

#### Scenario: Inspect a large pooled change

- **WHEN** a pooled p95 crosses both noise filters
- **THEN** the comparison shows both pooled values, the signed change and either pair support or insufficient session size
- **AND** the PR comment keeps this evidence in the collapsed deviations section
- **AND** a single PR series cannot establish a directional verdict

#### Scenario: Verify a reported regression

- **WHEN** an artifact claims a confirmed tail regression without sufficient pair evidence
- **THEN** the verifier rejects the inconsistent verdict after replaying the samples
- **AND** uncertainty on one operation remains unresolved even if another operation shows a confirmed regression
