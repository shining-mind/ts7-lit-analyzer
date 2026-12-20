# Spec Delta

## ADDED Requirements

### Requirement: Import coverage belongs to the committed registry view

The core SHALL make the supplied program's observed importer identities available to the host with the issues from the same committed registry generation. The evidence SHALL remain stable for readers of that view. It MUST NOT expose native objects or derive membership from program inputs, component presence or the current tab set.

#### Scenario: A refresh replaces the importer set

- **WHEN** a refresh changes import coverage while retaining the same configured project, program membership and an unaffected component
- **THEN** the new view exposes the successor's exact coverage and issues together, including coverage for importers without components
- **AND** readers holding the old view still see its original evidence

#### Scenario: A candidate loses ownership

- **WHEN** a candidate has a smaller observed graph and is cancelled or rejected before commit
- **THEN** neither its importer identities nor its issue list replace the committed evidence

#### Scenario: Separate consumers of the same program

- **WHEN** two independent server projects share a native program and have different scoped graphs
- **THEN** each view exposes only its own observed importers, including after one project refreshes or closes
