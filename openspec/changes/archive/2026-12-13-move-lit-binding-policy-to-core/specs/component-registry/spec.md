# Spec Delta

## MODIFIED Requirements

### Requirement: Checker-only semantic operations

Registry type queries and assignability SHALL use the semantic provider of the captured project and snapshot shared with embedded discovery. Public contracts SHALL carry opaque references and materialized display text only. Native types MUST NOT escape into registry views or host results. CEM `type.text` SHALL remain display documentation and MUST NOT drive assignability or serve as a fallback.

#### Scenario: Primitive assignability

- **WHEN** a consumer checks a string expression against a collected number property through the registry
- **THEN** the provider returns non-assignable using real checker types from the same snapshot

#### Scenario: Display text does not drive checking

- **WHEN** a member's `type.text` disagrees with its checker-resolved type
- **THEN** assignability uses the checker type and the text remains display-only

#### Scenario: Cross-snapshot rejection

- **WHEN** a registry operation receives a foreign reference or an old reference without an eligible successor
- **THEN** the operation is rejected instead of mixing checker handles

#### Scenario: Live type query

- **WHEN** a consumer queries a member type after an overlay update
- **THEN** the returned text and reference come from the current snapshot

### Requirement: Discovery-backed registry session

A registry session SHALL compose embedded discovery with a core-owned TS7 context without requiring a manifest. The core SHALL own client creation, native snapshot lifetime, overlay and scope coordination, and disposal. Discovery, registry queries and template checks SHALL use one final program and checker per published snapshot. The registry MUST NOT implement a parallel type model.

#### Scenario: Consumer project session

- **WHEN** a session is created for a TypeScript project that imports project and dependency components
- **THEN** collection produces a registry view containing both project and dependency components with their identities

#### Scenario: Overlay update through the session

- **WHEN** the session applies an unsaved source or dependency overlay
- **THEN** the registry receives the successor view and semantic operations use the successor snapshot

#### Scenario: Disposal

- **WHEN** the session is disposed
- **THEN** native resources are released and further session operations are rejected

#### Scenario: Consistent publication after expansion

- **WHEN** a scope change or overlay requires a program rebuild
- **THEN** a reader can capture either the previous context and view or the fully prepared successor pair, never a partial combination
- **AND** simultaneous discovery and core queries use the same client and the checker corresponding to their captured view

#### Scenario: Owner shuts down during native operations

- **WHEN** the registry closes with an active update and readers of current or evicted snapshots
- **THEN** it refuses new operations immediately, drains pending work, releases discovery and native resources exactly once and closes the shared client last
- **AND** repeated disposal waits for the same cleanup

### Requirement: Registry operation cancellation

Registry analysis, query, scope, enrichment, update and overlay removal operations SHALL honor optional cancellation signals and propagate them to participating discovery and core operations. Cancellation before publication MUST NOT replace the current view. Scope and overlay mutations SHALL commit the context and registry view together. A signal received after commit MUST NOT suppress the committed view or cause an abort rejection.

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

- **WHEN** the signal is aborted after the owner commits a scope change, overlay update, or removal but before the registry returns its result
- **THEN** the registry returns the committed view and, without an intervening mutation, the current view and a subsequent collection agree on snapshot, generation, and overlay provenance

### Requirement: Registry overlay removal

The registry session SHALL remove named overlays through the shared context owner and publish the resulting discovery snapshot and registry view together. Any remaining overlays SHALL stay effective for both discovery and core queries.

#### Scenario: Closing an unsaved source overlay

- **WHEN** a registry session removes an unsaved overlay
- **THEN** the current view uses configured content and exposes the corrected snapshot overlay provenance

### Requirement: Diagnostic TypeScript timing access

Registry sessions SHALL expose the shared TS7 client's serializable timing snapshot and reset operation. Measurements SHALL include discovery and direct core requests on that client exactly once, without synthesizing semantic metrics. Timing collection SHALL remain disabled unless explicitly requested by the host.

#### Scenario: Instrumented registry session

- **WHEN** a registry session is created with timing enabled and collects a view
- **THEN** its timing snapshot exposes the shared client's request, latency, and IPC measurements

#### Scenario: Disabled registry instrumentation

- **WHEN** timing is not enabled for a registry session
- **THEN** the session reports disabled, zeroed metrics and normal collection behavior is unchanged

#### Scenario: Shared timing reset

- **WHEN** a caller resets timing after collection and performs a direct core checker query that requires a native request
- **THEN** the next measurement includes that request once and excludes traffic from before the reset

## ADDED Requirements

### Requirement: Framework-neutral access to binding targets

Registry sessions SHALL expose public component records, attribute mappings, member provenance, completeness and opaque read and write references through the same contracts for all supported frameworks. They MUST NOT offer a binding strategy lookup, return Lit compatibility decisions or forward arbitrary type inspection requests.

#### Scenario: An attribute alias identifies a member

- **WHEN** a caller looks up an attribute whose public name differs from the backing property name
- **THEN** the registry identifies the mapped property and makes its member information available without deciding whether a boolean binding is valid

#### Scenario: Read and write types differ

- **WHEN** a caller requests read and write access to an asymmetric accessor from the same view
- **THEN** the results preserve the getter and setter roles independently and the caller can request them without selecting a framework

#### Scenario: Incomplete write evidence

- **WHEN** a caller requests a write target for a getter-only member or a setter whose required substitution cannot be resolved
- **THEN** the registry preserves the unavailable write result even if the read reference and documentation text are available

#### Scenario: Registry consumer after adapter removal

- **WHEN** a consumer uses the registry without creating a template analysis session
- **THEN** collection, member queries and generic checker-backed comparisons remain available without a Lit adapter, native types in the public view or a new type model

### Requirement: Consistent member access during template analysis

Member access SHALL use the captured project, native context and snapshot. Lazy enrichment MAY advance the registry generation within that snapshot. The operation SHALL adopt the current view returned by its own enrichment for subsequent lookups. A replacement context or snapshot SHALL supersede the operation. Only eligible reused members can resolve in a successor.

#### Scenario: Lazy enrichment within the same snapshot

- **WHEN** a template operation requests enrichment at generation G and receives the current view at a later generation within the same project, native context and snapshot
- **THEN** the operation continues with that returned view, resolves the enriched member against the captured expression and leaves unrelated components unenriched

#### Scenario: An enrichment result is already stale

- **WHEN** another operation has published a newer generation before the caller can adopt its enrichment result
- **THEN** the caller rejects the stale result even if the snapshot is unchanged and does not silently substitute the newer view

#### Scenario: A replacement overtakes member lookup

- **WHEN** an overlay, removal or scope expansion replaces the snapshot while a template operation awaits a member
- **THEN** the operation cannot combine its original expression with a replacement member or publish stale results into the current view

#### Scenario: Member reuse across a replacement

- **WHEN** discovery reuses one member and invalidates another with the same checker type
- **THEN** only the eligible member can supply a current handle through its registered successor and the invalidated member requires fresh lookup
