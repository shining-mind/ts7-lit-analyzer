# component-registry Specification

## Purpose

Provides the host-independent web-component registry in the analyzer core: adopted discovery contracts, indexing and lookup over discovery records, snapshot-scoped views, explicit completeness, and checker-only semantic operations shared by the CLI and editor hosts.

## Requirements

### Requirement: Framework-neutral registry contracts

The registry SHALL adopt the discovery engine's host-safe contracts as its public API: Custom Elements Manifest schema DTOs as the extensible base for declarations, members, attributes, events, slots, and CSS metadata, with identity, registration evidence, provenance, semantic references, and completeness as separate extensions. The core SHALL re-export these contracts without redefining them. Contracts MUST NOT contain live TypeScript runtime handles or Lit-specific fields.

#### Scenario: Serializable contracts

- **WHEN** a registry entry is serialized to JSON and parsed back
- **THEN** all contract fields survive without TypeScript API objects, functions, or overlay text

#### Scenario: Vanilla and Lit share one contract

- **WHEN** a vanilla `HTMLElement` component and a Lit component are represented in the registry
- **THEN** both use the same contract shapes, with framework differences confined to generic evidence and strategy fields

#### Scenario: Direct record adoption

- **WHEN** the registry receives discovery results from the engine
- **THEN** records are indexed without structural adaptation or contract translation

### Requirement: Component lookup by tag and declaration identity

The registry SHALL resolve components by registered tag name and by stable declaration identity, and SHALL expose component iteration with project and package identity. Lookup misses SHALL be explicit absences, not errors or fabricated entries.

#### Scenario: Registered tag lookup

- **WHEN** a consumer looks up a tag registered by a project or dependency component
- **THEN** the registry returns the component entry with its registrations, declaration identity, and provenance

#### Scenario: Unknown tag

- **WHEN** a consumer looks up a tag that no included component registers
- **THEN** the registry reports an explicit absence without inventing a component

#### Scenario: Stable identity across edits

- **WHEN** an overlay changes a component's source offsets without changing its module or class identity
- **THEN** the declaration identity remains stable while source-range evidence updates

### Requirement: Member, attribute, event, and slot access

The registry SHALL expose property, attribute, event, and slot access for a component, including attribute-to-property alias resolution derived from discovery metadata. Member access SHALL distinguish documented metadata from semantic member data.

#### Scenario: Property access

- **WHEN** a consumer requests a declared property of a component
- **THEN** the registry returns the member with its declaration evidence and semantic reference when collected

#### Scenario: Attribute alias resolution

- **WHEN** a consumer resolves an attribute name that discovery maps to a differently named property
- **THEN** the registry returns the aliased property and retains the attribute-to-property mapping evidence

#### Scenario: Event and slot access

- **WHEN** a component documents events or slots
- **THEN** the registry returns the documented event and slot records with their metadata provenance

### Requirement: Inheritance and declaration references

The registry SHALL expose superclass references with package and module identity when available, and inherited member origins through declaration evidence. Inheritance data SHALL come from discovery records without re-walking TypeScript ASTs in the registry.

#### Scenario: Dependency superclass reference

- **WHEN** a component inherits from a base class declared in a dependency
- **THEN** the registry exposes the superclass reference with the dependency's package and module identity

#### Scenario: Inherited member origin

- **WHEN** a component exposes a member declared in a base class
- **THEN** the member's declaration evidence identifies the base declaration rather than the subclass

### Requirement: Snapshot-scoped registry views

A registry view SHALL identify its project, snapshot, and generation. Applying a successor discovery result SHALL replace the view's data while unaffected entries may be structurally reused. Views SHALL expose snapshot-level overlay provenance without overlay text.

#### Scenario: View identity

- **WHEN** a registry view is created from a discovery result
- **THEN** the view reports the result's project, snapshot, generation, `containsOverlays`, and `overlayFiles`

#### Scenario: Successor replaces the view

- **WHEN** an overlay update produces a successor discovery result applied to the registry
- **THEN** affected entries reflect the update, unaffected entries remain available, and the view reports the successor snapshot and generation

#### Scenario: Unsaved dependency change

- **WHEN** an overlay changes a dependency member type consumed by a project component
- **THEN** the successor view exposes the updated consumer-facing semantics and the previous view retains its original data

### Requirement: Explicit completeness and unsupported metadata

The registry SHALL surface per-capability completeness as complete, incomplete, or not-collected, together with discovery issues. Empty optional metadata SHALL be presented as undocumented, never as confirmed absence, and incomplete semantics MUST NOT be presented as successful analysis.

#### Scenario: Unenriched entry

- **WHEN** a lazy-mode entry has not been semantically enriched
- **THEN** the registry reports its semantic capabilities as not-collected rather than complete or empty-success

#### Scenario: Incomplete member

- **WHEN** discovery marks a member's semantics incomplete with an issue
- **THEN** the registry surfaces the incompleteness and the issue instead of a resolved type

#### Scenario: Undocumented slots

- **WHEN** a component has no documented slot metadata
- **THEN** the registry reports slot coverage as undocumented or unknown, not as a confirmed absence of slots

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

### Requirement: Dependency identity through exports and re-exports

The registry SHALL retain canonical declaration identity for dependency components reached through exports, renamed re-exports, and package-manager symlinks, while preserving consumer-facing module and export provenance.

#### Scenario: Renamed re-export

- **WHEN** a project imports a dependency component through a renamed re-export
- **THEN** the registry entry keeps the original declaration identity and records the consumer-facing alias and module provenance

#### Scenario: Symlinked package

- **WHEN** a dependency is reached through a package-manager symlink
- **THEN** declaration identity uses the canonical real path while provenance retains the consumer-facing package path

### Requirement: Discovery-backed registry session

A registry session SHALL compose embedded discovery with a core-owned TS7 context without requiring a manifest. Core SHALL own API client creation, native snapshot lifetime, scope and overlay coordination and disposal. Discovery, registry queries and template checks SHALL use one final program and checker per published snapshot. The registry MUST NOT implement a parallel type model.

#### Scenario: Consumer project session

- **WHEN** a session is created for a TypeScript project that imports project and dependency components
- **THEN** collection produces a registry view containing both project and dependency components with their identities

#### Scenario: Overlay update through the session

- **WHEN** the session applies an unsaved source or dependency overlay
- **THEN** the registry receives the successor view and semantic operations use the successor snapshot

#### Scenario: Disposal

- **WHEN** the session is disposed
- **THEN** its owned native resources are released and further session operations are rejected

#### Scenario: Consistent publication after expansion

- **WHEN** a scope change or overlay requires a program rebuild
- **THEN** a reader can capture either the previous context and view or the fully prepared successor pair, never a partial combination
- **AND** simultaneous discovery and core queries use the same client and the checker corresponding to their captured view

#### Scenario: Owner shuts down during native operations

- **WHEN** the client owner closes with an active update and readers of current or evicted snapshots
- **THEN** it refuses new operations immediately, drains pending work, releases discovery and native resources exactly once and closes the shared client last
- **AND** repeated disposal waits for the same cleanup

#### Scenario: Standalone invocation

- **WHEN** the CLI or another existing consumer creates a registry without an editor connection
- **THEN** it retains its independent spawned client, overlay operations and disposal semantics without requiring VS Code

### Requirement: Server-owned registry connections

Server-backed project sessions MAY share a core-owned client within one connection. Connecting to an existing TS7 API pipe SHALL be independent of VS Code and of the presence of open documents.

#### Scenario: Connect before selecting a project

- **WHEN** a Node.js host supplies a compatible TS7 API pipe without a source path
- **THEN** core returns a connection without selecting a project or acquiring a snapshot
- **AND** the host can request a default project later or dispose the connection without making a query

#### Scenario: Evict one project on a shared connection

- **WHEN** one resident editor registry is disposed while another still reads its project on the same connection
- **THEN** the surviving session continues to analyze with its own references, and the shared client remains usable
- **AND** closing the final connection owner never stops the externally managed server

#### Scenario: Reconnect with repeated identifiers

- **WHEN** a new connection reuses project or snapshot identifiers from a disconnected server
- **THEN** previous references, caches and pending reads cannot provide evidence for the new session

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

### Requirement: Module-resolution fallback visibility

Registry views SHALL forward the discovery result's optional module-resolution checker-fallback count without interpreting it or issuing additional requests.

#### Scenario: Instrumented registry view

- **WHEN** an instrumented discovery result records checker fallbacks
- **THEN** its registry view exposes the same count for host diagnostics

#### Scenario: Uninstrumented registry view

- **WHEN** discovery instrumentation is disabled
- **THEN** its registry view omits the fallback count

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

### Requirement: Public member configuration evidence

The registry SHALL expose discovery's serializable member configuration evidence unchanged alongside the effective attribute mapping. Option provenance SHALL remain separate from CEM type text and opaque semantic references. Consumers SHALL be able to distinguish unavailable, unresolved and explicitly supplied options without a framework-specific registry API.

#### Scenario: Exact name lookup

- **WHEN** a collected component has the default Lit mapping for `readOnly`
- **THEN** resolving `readonly` identifies the property `readOnly` and looking up the property uses its original case
- **AND** resolving `readOnly` as an attribute does not silently introduce a second alias

#### Scenario: Explicit alias through enrichment

- **WHEN** an indexed component with `attribute: 'is-read-only'` is enriched on demand
- **THEN** uncollected metadata was distinguishable from absent options before enrichment
- **AND** the enriched view agrees with eager collection, resolves only the configured name for that property and preserves option evidence across a JSON round trip

#### Scenario: Unresolved override preserves property access

- **WHEN** a subclass replaces the configuration of `readOnly` with unresolved options and the base exposes `base-read-only`
- **THEN** eager and enriched registry views resolve neither `base-read-only` nor `readonly` to the derived property and report incomplete attribute coverage with the subclass issue
- **AND** the derived property remains available by its original name with its checker-backed type and unrelated aliases remain usable
- **AND** removing the override in a successor snapshot restores the inherited mapping without changing a retained view

#### Scenario: Evidence remains host safe

- **WHEN** the registry exposes options backed by an unsaved converter declaration
- **THEN** the record identifies the member, strategy, option, form, file and range without exposing source bodies, live functions or native objects
- **AND** reading evidence performs no additional type query and yields no binding verdict

### Requirement: Navigation evidence in registry views

The registry SHALL preserve canonical declaration and identifier spans together on public lookup results. An alias or inherited lookup SHALL retain the declaring symbol's evidence from the same view. The registry MUST NOT reconstruct missing spans from display names, documentation or source searches.

#### Scenario: An alias is inherited and then overridden

- **WHEN** a base field supplies an effective attribute alias and the derived component inherits the field
- **THEN** the attribute mapping and property lookup identify the same base member with identical file, full range and identifier span
- **WHEN** a successor overrides the member or removes the alias
- **THEN** lookup follows the effective override or returns no mapping and cannot retain the previous member's location for the changed target

#### Scenario: Enrichment and stale evidence

- **WHEN** an indexed class gains member evidence through lazy enrichment
- **THEN** class, field and method lookups on the adopted generation agree with fresh eager discovery, including the actual declaring base
- **AND** a cancelled or rejected successor cannot replace the committed spans or combine a new full range with an earlier selection

#### Scenario: Documentation without a declaration

- **WHEN** an attribute, event or slot is documented without a corresponding named declaration
- **THEN** its documentation remains available with its verified source ranges and no fabricated semantic member reference

#### Scenario: Equal names across owners and kinds

- **WHEN** a derived component documents an inherited event again or uses the same name for multiple kinds of API
- **THEN** the registry preserves enough source evidence to distinguish each kind and nearest declaring owner, including multiple tags on one owner

### Requirement: Transactional refresh of a server-backed registry

The core SHALL support a synchronized successor within one server-backed registry lifetime while preserving independent project opens. It SHALL make the new program context, discovery result and registry view current together after validation. A successful replacement SHALL advance the registry generation. Preparation MUST NOT expose partial state or transfer native handles between programs.

#### Scenario: An existing registry adopts a new program

- **WHEN** a caller refreshes the same live server project with a synchronized program and an updated consumer set
- **THEN** the registry keeps its logical project identity and exposes a newer generation with the successor snapshot and the verified reused records
- **AND** a reader can capture either complete context and view pair, and all checks for a pair use its own final program

#### Scenario: Preparation fails or loses ownership

- **WHEN** a candidate fails validation, is cancelled or is superseded before commit
- **THEN** it cannot update the committed view, generation, scope, member eligibility or current query results
- **AND** its resources are released exactly once and a subsequent live refresh can proceed from the last committed state

#### Scenario: A reader outlives replacement

- **WHEN** an earlier template check is waiting for a native response during replacement
- **THEN** the captured program stays leased until the operation settles and the old check cannot publish a current result
- **AND** retiring the predecessor releases it exactly once without revoking the successor or undoing a committed refresh on late cancellation

#### Scenario: Concurrent refresh and enrichment

- **WHEN** another mutation advances a registry while refresh or enrichment is pending
- **THEN** the operations serialize or reject superseded work without overwriting newer evidence or relabelling an old template result

#### Scenario: Independent opens and connection shutdown

- **WHEN** two independent sessions share a connection, even for the same native project, and one refreshes or closes
- **THEN** each session accepts only its own eligible references and the surviving session remains usable
- **AND** connection shutdown refuses new work, drains or interrupts pending work according to the pipe state and releases owned resources without terminating the server

### Requirement: Evidence of server project inputs

A server-backed registry SHALL supply host-neutral evidence of possible contributors tied to its committed canonical project and snapshot. Evidence SHALL distinguish verified exclusion from uncertainty and cover program membership beyond the selected consumers, including declarations, global inputs, registration sources and referenced projects. It MUST NOT expose native handles or use project identity alone to establish independence.

#### Scenario: An input lies outside the selected consumers

- **WHEN** a caller checks the influence of a file in a referenced project, a shared root, a declaration or a registration outside the consumer's import chain
- **THEN** a possible contributor cannot be classified as independent solely because it is unselected, has no tab, has another default project or lacks a direct import
- **AND** an existing source in a disjoint configured program can be excluded when the available evidence proves it cannot contribute

#### Scenario: Evidence follows the committed program

- **WHEN** preparation changes the program's membership, configuration or references
- **THEN** new evidence becomes current with the corresponding committed view and a rejected candidate exposes no replacement evidence
- **AND** evidence from another lease owner, a superseded snapshot or a disposed project cannot justify exclusion in the current one

### Requirement: External source synchronization on server refresh

The core SHALL check host-supplied external input expectations on the same canonical program used for discovery and queries. A mismatch or missing required proof SHALL prevent successor commit and remain distinguishable from connection failure. The server SHALL retain ownership of its buffers.

#### Scenario: A changed dependency reaches the server late

- **WHEN** an external input has new text but the first candidate still has its old text despite matching consumer versions
- **THEN** the candidate is released without publication and the previous committed state is unchanged
- **AND** a later matching candidate can commit using the complete current set of tracked and external expectations

#### Scenario: A former contributor is removed

- **WHEN** the caller reports deletion of a contributing source and an older candidate still includes the deleted source
- **THEN** the candidate cannot satisfy the deletion expectation
- **AND** a synchronized candidate can reflect its verified absence or a newly resolved replacement without requiring the deleted source to remain a member

#### Scenario: Membership changes legitimately

- **WHEN** a configuration change removes a former input or resolution moves to a different source
- **THEN** the current configuration, membership and resolution determine which sources must match
- **AND** the absence of an unrelated file does not prevent acceptance and an unexplained missing required contributor cannot pass validation

### Requirement: Provenance of recovered metadata

The registry SHALL distinguish verified, explicitly disabled, unresolved and absent facts independently for each affected binding. It SHALL retain serializable evidence of the owner and origin through eager collection and lazy enrichment while preserving canonical checker references and declaration ranges.

#### Scenario: An installed implementation contradicts a stale manifest

- **WHEN** a manifest still exposes an alias and a verified current configuration renames the attribute, disables it or marks the field as state
- **THEN** only the current effective mapping, if any, is available
- **AND** the inherited alias and a guessed default cannot reappear through manifest enrichment

#### Scenario: Documented aliases follow the current effective mapping

- **WHEN** a JS-only rebuild changes the alias of `variant` from its documented `appearance` to `variant-name` while the declaration remains byte-identical
- **THEN** eager and lazily enriched views resolve only `variant-name` to the canonical field, whether the old or the new name is requested first
- **AND** the declaration description and JSDoc ranges remain accessible as documentation without reactivating the old binding
- **AND** state or explicit disabling removes both names for that field while a separate standalone documented attribute survives

#### Scenario: Supplementary names preserve their exact lookup keys

- **WHEN** either supported default configuration for `readOnly` is confirmed by supplementary JS
- **THEN** both eager and lazily enriched views resolve `readonly` exactly once and only `readOnly` for property access
- **AND** a verified explicit `isReadOnly` alias resolves under that spelling alone
- **AND** a field with no mapping evidence resolves under none of these attribute names

#### Scenario: More than one owner can supply a name

- **WHEN** unrelated members compete for the same effective alias without a unique winner, or a nearer unresolved override could replace an inherited mapping
- **THEN** the affected resolution remains incomplete in every collection order
- **AND** unrelated mappings and current property types remain available

### Requirement: Artifact-sensitive registry views

The registry SHALL account for supplemental inputs and lookup misses separately from program membership. It SHALL publish new evidence atomically with the dependent records and invalidate obsolete results even if declaration contents and TS7 identity have not changed.

#### Scenario: Only the alias changes in the build output

- **WHEN** a rebuilt runtime changes `appearance` to `variant-name` while the declaration is byte-identical
- **THEN** the successor exposes only the new alias and agrees with fresh discovery on the same inputs
- **AND** a reader holding the preceding view retains its original facts until release

#### Scenario: A previously missing file appears or disappears

- **WHEN** a relevant manifest or runtime module appears, disappears or is redirected by package resolution
- **THEN** the next current view reflects the available evidence, including fallback to independent facts
- **AND** a cancelled update cannot publish a mixture of old and new facts

#### Scenario: A previously unverifiable runtime becomes readable

- **WHEN** a previously denied or unsupported module is replaced with readable supported JS while its declaration and manifest stay unchanged
- **THEN** the successor replaces the affected fallback or unresolved evidence with the verified mapping or explicit negative and clears only the resolved gap
- **AND** current results agree with fresh discovery in either lookup order without reviving an obsolete alias

#### Scenario: A manifest describes only part of the component

- **WHEN** the installed implementation is absent and the manifest is partial, missing, empty or malformed
- **THEN** explicit unambiguous names and documentation survive but the remaining attribute coverage is incomplete
- **AND** standalone manifest attributes provide names and prose without a property, semantic type or property navigation target
- **AND** conflicting manifest and field-linked documentation aliases without a verified winner are both withheld in either lookup order

#### Scenario: A selected base dependency changes independently

- **WHEN** only the selected base's JS changes from opaque to a verified rename or explicit negative and back, or only its manifest changes or disappears
- **THEN** lazy and eager readers in either lookup order agree with fresh discovery on names, origins, declaring targets and remaining coverage
- **AND** importing the same base directly is unnecessary and an independently imported second copy cannot replace the selected evidence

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

### Requirement: Isolated verification of mapped source locations

The server-backed core SHALL support checking a candidate location against the canonical declaration and supplied source text without adding that file to a program, opening a project or changing registry evidence. It SHALL return only host-independent location data for a unique corresponding declaration or named documentation target. This check MUST NOT produce semantic references or new component facts.

#### Scenario: An external base is available only as a declaration

- **WHEN** a caller verifies a mapped member of a base class whose original source lies outside the consumer program
- **THEN** the successful result identifies the full source declaration and its exact name within the supplied text
- **AND** registry and template queries retain the original declaration, component identities, checker types, generation and consumer membership

#### Scenario: Matching text has the wrong context

- **WHEN** the proposed position has the expected spelling but a different enclosing declaration, incompatible member kind or unrelated documentation tag
- **THEN** verification returns no replacement location and leaves the original target usable
- **AND** it does not search for an alternative by name

#### Scenario: External source lacks a clear owner

- **WHEN** the candidate is ambiguous, has invalid syntax affecting the target or cannot establish the enclosing owner
- **THEN** verification supplies no guessed span and does not change analysis coverage or start dependency discovery

#### Scenario: Verification finishes after disposal or cancellation

- **WHEN** a request loses its view, is cancelled, fails or finishes successfully while temporary syntax resources are leased
- **THEN** temporary resources are released exactly once and only a successful current request can return a replacement
- **AND** independent project readers continue using their own views without acquiring the mapped file

### Requirement: Independent evidence of a committed change

A server registry SHALL make a verified input transition observable with the lease it commits. It SHALL distinguish continuity of observation, unchanged subscription inputs, reusable records and independence of semantic consumers. Each permission MUST be justified separately and expire with its owner.

#### Scenario: An observed edit with a changed API

- **WHEN** a resident replaces the edited source with the correct program version and all other observation inputs remain valid
- **THEN** it can preserve verified dependency data without claiming that other consumers are independent of the change
- **AND** a previous member reference can cross the transition only for a retained, eligible origin and only with a fresh checker handle

#### Scenario: Another revision arrives during retirement or enrichment

- **WHEN** the successor commits and a new observed change arrives before the prior operation finishes retiring its old lease, or enrichment advances a generation on the same program
- **THEN** the committed input identity remains available independently of diagnostic acceptance and enrichment
- **AND** a rejected candidate, retired owner or superseded generation cannot authorize current provider results

#### Scenario: Loss of continuity

- **WHEN** an input is stale, observation was interrupted, an external change is unaccounted for or a caller cannot supply a verified predecessor
- **THEN** the registry synchronizes or reconciles uncertain inputs before publication and never derives a change set from editor version or project identity alone
- **AND** unobserved server clients and CLI execution retain their own independent correctness checks

#### Scenario: A revision changes coordinates without changing lookup keys

- **WHEN** a server revision moves a declaration or changes its members while the ordered declarations, file owners, registered names, aliases and scopes stay the same
- **THEN** the registry can reuse the positions for these keys without rebuilding each lookup table
- **AND** tag, identity and file lookups read the records of the requested generation, including moved ranges
- **AND** a change to any such key or its priority updates the winning declaration and conflict evidence while prior views retain their original answers

### Requirement: One component entry for both evidence sources

The registry SHALL accept CEM and discovery evidence into the same component entries and lookups. Presentation entries SHALL distinguish manifest, discovery and mixed contributions. Joining documentation to discovery SHALL require evidence for the same class and package instance. A provisional identity MUST NOT imply a project, registration, declaration, range or semantic reference. The snapshot view SHALL continue to expose only actual discovery records.

#### Scenario: A manifest class resolves to a canonical declaration

- **WHEN** a provisional class identified by a package instance and module is uniquely associated with a discovered declaration in the current project
- **THEN** presentation uses one entry with the discovery record and eligible documentation, without duplicate tag or member choices
- **AND** declaration and semantic lookups keep using the discovery record
- **AND** a registration-only discovery record cannot replace the entry's unexamined member documentation or turn it into collected semantics

#### Scenario: Components in different projects or package instances share a name

- **WHEN** equal tag and class names occur in separate package copies, projects, registration scopes or pending document lifetimes
- **THEN** their facts stay isolated, and two competing class declarations for the same tag in one lookup supply no preliminary answer
- **AND** canonical discovery can establish a winner without borrowing documentation from the other class declaration or masking an actual discovery conflict

#### Scenario: Presentation facts are retained without semantic authority

- **WHEN** an entry retains independent CEM facts alongside discovery evidence
- **THEN** its origins distinguish mixed evidence from a sole source, and the canonical view keeps its original discovery record
- **AND** preliminary fields, events, slots and CSS metadata cannot change semantic member lookup, optional metadata coverage, rule inputs, registration order, issue lists, observed importers or checker references
- **AND** a deployment without preload obtains the same canonical view and checks

### Requirement: Component presentation with scoped completeness

The registry SHALL derive a presentation entry from the current discovery view and applicable CEM evidence. Verified bindings SHALL displace conflicting CEM aliases for the affected fields. Field omission requires an exhaustive field set. Independent documentation remains eligible under the current identity and revision checks.

#### Scenario: Only part of a component was fully analyzed

- **WHEN** a component has a verified rename of `variant` from `appearance` to `variant-name`, a disabled mapping on `pending` and independently applicable documentation on `tone`
- **THEN** the entry withholds the replaced and disabled aliases and retains the independent documentation
- **AND** an unresolved conversion still grants no conversion-dependent choice

#### Scenario: Only an authoritative domain can prove an omission

- **WHEN** discovery proves the exhaustive field set for a supported component declaration and the set excludes a previously documented field
- **THEN** that field and dependent field claims are displaced without suppressing a separately supported standalone attribute
- **AND** a partial enumeration, unresolved base, registration-only result or successful batch by itself cannot justify that removal

#### Scenario: An empty event collection leaves documented events eligible

- **WHEN** event extraction returns no documentation or only a subset of documented names
- **THEN** the entry retains applicable CEM events for the verified component or declaring ancestor independently of the unknown-event rule level
- **AND** eligible completion and hover preserve that documentation even when canonical evidence supports an enabled unknown-event diagnostic for the same name; disabling the rule suppresses only the diagnostic
- **AND** verified evidence for the same name and kind wins once, with the declaration that supplies it, and the canonical coverage still describes discovery's own extraction
