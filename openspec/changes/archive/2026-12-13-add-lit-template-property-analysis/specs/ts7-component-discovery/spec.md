# Spec Delta

## MODIFIED Requirements

### Requirement: Explicit inputs and semantic module inclusion

Standalone collection SHALL use roots explicitly supplied by the caller and accept package and source entrypoints in eager and lazy modes. Consumer-project collection SHALL derive dependency entrypoints from actual project imports. The engine SHALL include their required semantic closure without fixed-depth assumptions, arbitrary package-public-root inference, or unreferenced package scans.

#### Scenario: Standalone input roots

- **WHEN** a one-shot caller supplies package or source entrypoints
- **THEN** the engine analyzes their reachable component semantics without guessing additional public entrypoints

#### Scenario: Consumer-project dependency roots

- **WHEN** project TypeScript imports a dependency component entrypoint
- **THEN** that resolved entrypoint seeds dependency discovery and its required semantic closure

#### Scenario: Internal re-export chain

- **WHEN** a public JavaScript entrypoint reaches a component through multiple relative re-exports
- **THEN** every required module is included and the consumer-facing member has its real type rather than an exclusion-induced `any`

#### Scenario: Transitive package re-export

- **WHEN** package A reaches a component through package B
- **THEN** the engine includes the required public semantic modules from both packages

#### Scenario: Unreferenced package

- **WHEN** an installed package is absent from the included project/dependency graph
- **THEN** the engine does not add its components

#### Scenario: Explicit standalone dependency entrypoint

- **WHEN** a caller supplies a package entrypoint under `node_modules` as a standalone root and requests collection eagerly or includes that root in a lazy scope
- **THEN** both modes discover its public components without analyzing dependency render templates or including unrelated packages

### Requirement: Logical operation cancellation

Session analysis, query, scope, enrichment, update, and overlay removal operations SHALL accept an optional cancellation signal. Cancellation before publication SHALL reject with the abort reason and MUST NOT publish results or commit changes. For scope changes and overlay updates or removals, publication occurs when the session makes the new state current. A later signal MUST NOT reverse that commit or turn success into cancellation. Native request termination MUST NOT be claimed.

#### Scenario: Pre-cancelled operation

- **WHEN** an operation is called with an already-aborted signal
- **THEN** it rejects with the abort reason before starting operation work

#### Scenario: Cancelled overlay update

- **WHEN** cancellation occurs before an overlay update commits
- **THEN** no successor becomes current, the prior overlay state is restored, and a later collection remains usable and reflects the prior content

#### Scenario: Cancelled lazy scope extension

- **WHEN** cancellation occurs before a lazy scope request commits
- **THEN** the requested scope and result are not committed and the existing active scope remains usable

#### Scenario: Native request completes after cancellation

- **WHEN** the underlying TypeScript request cannot be cancelled and completes after the operation was aborted
- **THEN** its completion is not published as a successful current operation

#### Scenario: Cancelled overlay removal

- **WHEN** cancellation occurs before the session commits removal of an overlay
- **THEN** removal rejects with the abort reason and the prior overlay, source membership, and generation remain current

#### Scenario: Abort during cleanup after commit

- **WHEN** the session has committed a scope change, overlay update, or removal and the signal is aborted before the caller receives the result
- **THEN** the operation returns the committed result and subsequent reads observe the change unless a later operation supersedes it

## ADDED Requirements

### Requirement: Ordered lazy scope and overlay changes

A lazy session SHALL process overlay additions, replacements, and removals in request order. Initial scope construction and source validation SHALL observe earlier committed overlay changes. After initialization, scope extensions and overlay changes SHALL commit in request order. An obsolete scope MUST NOT restore content or membership invalidated by a later edit.

#### Scenario: Pending overlay before initial discovery

- **WHEN** a first scope or source validation starts while an earlier overlay change is pending
- **THEN** it observes the updated content and membership if that change commits, or the prior state if it is cancelled before commit

#### Scenario: Queued overlay removal

- **WHEN** a caller requests removal before a preceding addition of the same overlay finishes
- **THEN** the session checks for the overlay after processing the addition and restores the configured virtual or filesystem content on removal

#### Scenario: Edit invalidates an initial scope

- **WHEN** an edit commits while an initial scope is still being built from the previous content
- **THEN** the obsolete scope is never published and a subsequent request can build a scope from the edited content

#### Scenario: Concurrent active scope expansion and edit

- **WHEN** an expansion requests a non-root project file and an overlapping edit removes its only import
- **THEN** an expansion requested first can commit before the edit drops the file, an expansion requested after the edit rejects the excluded file, and neither order leaves stale membership

#### Scenario: Removal preserves remaining roots

- **WHEN** an overlay removal makes a scoped file unreachable while other files remain configured roots or are still reachable from them
- **THEN** only the unreachable file drops out of scope and remaining scoped files stay available without another scope request
