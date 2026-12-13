# Spec Delta

## MODIFIED Requirements

### Requirement: Snapshot-scoped semantic references

Collected references SHALL identify their project and snapshot and remain opaque in public records and query results. Discovery and the embedded context owner MAY resolve references only within a checked operation on the captured snapshot. Checker operations SHALL use native handles of the correct kind from that one project and snapshot. Only an explicitly registered successor can resolve a reused member in a new snapshot.

#### Scenario: Primitive assignability

- **WHEN** the engine checks a string expression against a collected number property
- **THEN** it uses real checker types from the same snapshot and returns non-assignable

#### Scenario: Cross-snapshot reference

- **WHEN** a semantic reference is supplied to a different project or to a snapshot with no eligible successor for it
- **THEN** the engine rejects the operation instead of mixing checker handles

#### Scenario: A borrowed context resolves a member

- **WHEN** embedded discovery supplies a member reference to its context owner
- **THEN** the owner can use its checked native type within the matching operation without exposing the handle through a component record or host result

#### Scenario: A second program has the same inputs

- **WHEN** another session loads the same project files with the same TypeScript runtime and receives the first session's reference
- **THEN** it rejects the reference before any comparison even if local identifiers and type text match

## ADDED Requirements

### Requirement: Independent discovery and context ownership

Discovery SHALL support both self-managed and embedded execution. A self-managed session SHALL own its TS7 client and snapshots. Embedded discovery SHALL borrow the owner's context, use its lifecycle and release only discovery-owned resources. The ownership choice SHALL be independent of input selection and eager or lazy collection. The engine MUST NOT depend on the analyzer core.

#### Scenario: Equivalent discovery under both owners

- **WHEN** self-managed and embedded sessions use equivalent explicit roots or consumer configurations, overlays and collection settings
- **THEN** their ordered records, member roles, evidence, completeness and issues agree apart from session-specific identities, including after lazy enrichment

#### Scenario: Detach embedded discovery

- **WHEN** an embedded discovery instance is disposed twice while the owner's context is still open
- **THEN** it rejects new discovery work and releases its own resources once without disposing the borrowed snapshot or closing the owner's client

#### Scenario: Self-managed session closes

- **WHEN** a caller closes the existing discovery entry point after using generic semantic queries
- **THEN** the session releases its own native resources exactly once after outstanding work finishes without requiring an external owner

### Requirement: Final program after graph expansion

Embedded discovery SHALL coordinate additional program roots with the owner, preserving configured project references, overlays, scoped collection and project-wide indexing. Only the final context SHALL supply published records, semantic references and checker operations. Intermediate builds MUST NOT become externally visible.

#### Scenario: Dependency expansion changes the final program

- **WHEN** module resolution or lazy registration indexing requires additional roots during a build
- **THEN** discovery requests the expansion from the owner and all published member types and template expressions use the final checker
- **AND** temporary programs release their resources without invalidating the published snapshot

#### Scenario: Preparation fails before publication

- **WHEN** a graph rebuild fails or is cancelled before a replacement commits
- **THEN** the previous snapshot, scope, overlay provenance and references remain usable and the owner cleans up abandoned native resources exactly once

#### Scenario: Lazy initialization and subsequent removal

- **WHEN** an embedded lazy session is created, a first scope reaches a referenced source and an edit later removes its only import
- **THEN** creation alone performs no eager collection, referenced-source redirection works without generated declarations and the removed source is not retained as an artificial root

### Requirement: Public API discovery independent of consumer binding policy

Discovery SHALL recognize components and extract their public API across supported frameworks without classifying Lit binding values or deciding how a consumer may use them. Its sessions and framework strategies MUST NOT offer a binding policy, a binding verdict or a replacement API for traversing arbitrary checker types. Discovery MUST NOT analyze render templates to extract public API metadata.

#### Scenario: Discovery without a template analyzer

- **WHEN** a standalone consumer collects vanilla and Lit components with registrations, reactive metadata, inherited members and documented CSS parts
- **THEN** it receives the same public records, evidence and completeness without loading the analyzer core or checking consumer bindings

#### Scenario: Public declarations and consumer usage differ

- **WHEN** a component documents the CSS part `label` and a consumer uses `::part(icon)` or binds an undeclared property
- **THEN** discovery preserves the documented part and adds neither a part nor a member from the consumer's usage

#### Scenario: Markup in the component implementation adds no public metadata

- **WHEN** a component documents `label` with `@csspart` and its own render template contains `part="icon"` with no corresponding declaration or documentation
- **THEN** the collected CSS parts include `label` only, and collection does not inspect the template to infer parts, slots or other public API metadata

#### Scenario: Explicit dependency root

- **WHEN** a package entry point under a dependency is selected as a discovery root
- **THEN** its public API remains discoverable while its render templates remain excluded from analysis

#### Scenario: Component collection without template requests

- **WHEN** eager collection or lazy enrichment visits a component without a request to analyze consumer templates
- **THEN** no extra checker work is performed to identify Lit sentinels, classify static values, validate boolean bindings or inspect listener objects

### Requirement: Generic discovery operations after binding migration

Standalone discovery SHALL preserve neutral tagged-template extraction, expression and member references, type display and checker-backed assignability. Removing the binding adapter MUST NOT require callers to select a framework or supply an analyzer session for these operations.

#### Scenario: Extract and compare through the standalone entry point

- **WHEN** a standalone caller extracts a project template, obtains an expression by its exact range and compares it with a member write reference from the same snapshot
- **THEN** the caller receives a serializable record and the checker's assignment result without receiving a Lit verdict or a native type

#### Scenario: Discovery package consumed in isolation

- **WHEN** a consumer imports the packed engine without installing the analyzer core
- **THEN** framework recognition and generic semantic queries remain available and the public declarations contain no template binding adapter or Lit compatibility types
