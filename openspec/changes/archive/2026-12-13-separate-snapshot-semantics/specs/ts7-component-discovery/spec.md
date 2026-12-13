# Spec Delta

## ADDED Requirements

### Requirement: Collection-independent semantic queries

Within a final project snapshot, semantic queries SHALL use the same checker context as eager collection and lazy enrichment. Querying an expression MUST NOT require collection of an unrelated component or materialization of unrelated member types. Results SHALL be independent of which consumer requests a type first.

#### Scenario: Expression before component enrichment

- **WHEN** a scoped Lit template binds `.count=${value}` to an indexed component whose members have not yet been enriched
- **THEN** the type of `value` is available by its original expression range without resolving `count`, initiating component enrichment or constructing another program

#### Scenario: Expression and member queried in either order

- **WHEN** a consumer requests the same expression range repeatedly and resolves a member in either order within one snapshot
- **THEN** repeated range queries identify the same snapshot type reference and the checker returns the same assignability result in both orders

#### Scenario: Distinct accessor types

- **WHEN** an eagerly collected or lazily enriched accessor has different getter and setter types
- **THEN** the read and write operations expose their respective checker types and requesting one does not substitute its result for the other

### Requirement: Standalone discovery and opaque member references

Standalone discovery SHALL remain usable without an analyzer host or a caller-managed semantic session. Discovery SHALL resolve opaque expression and member references to native types from one snapshot before invoking its checker.

#### Scenario: Standalone component discovery

- **WHEN** a standalone caller supplies explicit roots with vanilla and Lit components through the existing discovery entry point
- **THEN** discovery manages its own checker lifetime and returns the same component records, evidence and member type results without loading the analyzer core

#### Scenario: Check property assignment using opaque references

- **WHEN** a caller supplies opaque references to an expression type and a component property's write type from the same snapshot
- **THEN** discovery returns the checker's verdict on whether the expression is assignable to the write type without requiring the caller to supply a CEM record or native TypeScript objects

### Requirement: Stable member reference identity

Within one snapshot the owning component, member name and access role SHALL identify one logical origin. Repeating an origin with the same native handle and kind SHALL return its original reference. A conflicting handle or kind MUST be rejected without replacing the existing reference. Distinct origins MUST remain independently invalidatable.

#### Scenario: Repeated eager and lazy lookups preserve member identity

- **WHEN** a caller looks up a member, another member with the same primitive type and then the first member again within one eager or lazy snapshot
- **THEN** the first member retains its reference and the second has a distinct reference, including when both inherit the same declaration

#### Scenario: Conflicting registration preserves the original reference

- **WHEN** an existing origin is registered again with a different native handle or handle kind within the same snapshot
- **THEN** registration fails and the original reference still resolves to its original handle

### Requirement: Successor eligibility by reference origin

Only references explicitly associated with reused component records SHALL resolve through a successor. Each resolution SHALL produce a current-snapshot handle of the requested kind. Equal native types, equal display text and lookup order MUST NOT confer eligibility on another reference.

#### Scenario: Reused and invalidated components share a primitive type

- **WHEN** two components expose a number member, an overlay invalidates only one component and their original references are queried in either order
- **THEN** only the reused member resolves through the successor and the invalidated member requires a fresh lookup

#### Scenario: Successor rejects a stale expression reference even when a reused member has the same type

- **WHEN** an expression and a retained member resolve to the same checker type before snapshot replacement
- **THEN** the old expression reference is rejected in the successor even after the retained member resolves successfully

#### Scenario: Concurrent eager successor queries share one class collection

- **WHEN** read, write and method signature references of one reused eager component are resolved concurrently
- **THEN** registration does no recollection and at most one deferred class collection supplies all three current handles for that component in the successor snapshot

#### Scenario: Concurrent lazy successor queries share one instance lookup

- **WHEN** previously issued read, write and materialized method signature references of one reused lazy component are resolved concurrently
- **THEN** registration performs no type lookup and all requests share at most one current instance-type resolution for that component without recollecting the class

#### Scenario: Invalid reference kind or project

- **WHEN** a caller supplies a signature as a type, a type as a signature or a reference from another project
- **THEN** the operation fails before invoking a checker comparison or an unrelated successor resolver

### Requirement: Isolation of in-flight semantic queries

Semantic queries SHALL retain the snapshot captured for the operation under the session's existing cancellation, publication and retention rules. Pending work MUST NOT install old results in a newer snapshot or keep a disposed project's checker state available to new queries.

#### Scenario: Overlay overtakes a query

- **WHEN** a new overlay changes the target type while a comparison is pending
- **THEN** the pending operation uses only its captured snapshot or is cancelled and a fresh comparison sees the new type

#### Scenario: An update evicts a snapshot with pending readers

- **WHEN** a single update at retention bound zero or successive updates at a positive bound evict the snapshot used by a pending comparison
- **THEN** the update completes without waiting for the comparison, and the evicted snapshot leaves the retained history immediately
- **AND** the comparison can finish on the captured checker before the last reader releases the native snapshot exactly once
- **AND** new queries reject the old expression and invalidated member references both before and after that release

#### Scenario: Shutdown during native work

- **WHEN** the session closes with a pending update or queries using a current or evicted snapshot
- **THEN** new queries fail immediately and the session waits for ongoing native work and snapshot cleanup before closing the TS7 client
- **AND** failures and logical cancellation release their captured snapshot just as successful queries do

#### Scenario: Release after replacement

- **WHEN** a retained predecessor reaches the end of its lifetime
- **THEN** new queries cannot access its released checker state and eligible successors resolve using only the current snapshot
