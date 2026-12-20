# Spec Delta

## ADDED Requirements

### Requirement: Observed importers on a supplied program

For each supplied program discovery SHALL identify the modules covered by its unresolved import checks, including importers with no remaining gaps. This evidence SHALL use the same file identities and scoped graph as the issues. It MUST NOT expand the graph, issue extra resolution requests or depend on timing collection.

#### Scenario: An indexed file leaves the observed graph

- **WHEN** A and B are independent consumers, B has a missing import and the successor checks only A while B remains indexed in the program
- **THEN** the first result covers both files and reports B's missing import
- **AND** the successor covers A and excludes B from both observed importers and unresolved issues

#### Scenario: A dependency remains reachable after close

- **WHEN** A imports B transitively, B ceases to be a scope root and its missing import later resolves while A still reaches it
- **THEN** both successors include B in import coverage and only the first still reports its missing import
- **AND** lazy enrichment preserves the evidence for the same graph with instrumentation disabled or enabled

#### Scenario: The final path disappears without closing a tab

- **WHEN** A is the only consumer and an edit removes its last path to an importer C
- **THEN** the successor excludes C even if the configured program still contains C
- **AND** the preceding result retains its original coverage and issues
