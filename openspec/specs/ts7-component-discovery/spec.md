# ts7-component-discovery Specification

## Purpose

Collects framework-relevant web-component facts and real TypeScript 7 semantics from project sources and public dependency APIs without executing user code.

## Requirements

### Requirement: Checker-backed component collection

The engine SHALL use TypeScript 7 programs and checkers for parsing, symbols, aliases, inheritance, members, JSDoc, and types. It MUST NOT implement a parallel class/type analyzer or execute discovered modules.

#### Scenario: TypeScript component

- **WHEN** a project TypeScript class declares fields, accessors, and methods
- **THEN** the engine returns their checker-derived declarations, signatures, types, and source identity

#### Scenario: JavaScript inheritance

- **WHEN** a raw JavaScript component inherits public members from another JavaScript class
- **THEN** the checker resolves the base chain and inherited member origins without a custom inheritance walk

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

### Requirement: Canonical module and declaration identity

The engine SHALL resolve package exports, `main`, ESM, CommonJS, aliases, and re-exports to canonical declarations. Package identity SHALL use canonical real paths while retaining consumer-facing module and export provenance.

#### Scenario: Named alias

- **WHEN** a consumer imports a component through a renamed export
- **THEN** the result retains the exported alias and resolves the original class declaration

#### Scenario: Pnpm symlink

- **WHEN** a dependency is reached through a package-manager symlink
- **THEN** declaration identity uses the resolved real path and provenance retains the consumer-facing package path

### Requirement: Declaration authority

When declarations are available, they SHALL be the sole authority for public class shape, inheritance, members, and semantic types. JavaScript SHALL only supplement registration or framework metadata; the engine MUST NOT compare or reconcile declaration and implementation shape.

#### Scenario: Declaration and implementation types differ

- **WHEN** a declaration and its JavaScript implementation describe different member types
- **THEN** the engine returns the declaration type and does not report a conflict

#### Scenario: Declaration and implementation exports differ

- **WHEN** an export described by declarations is absent from JavaScript
- **THEN** declaration-backed public semantics remain valid and no implementation-consistency error is invented

#### Scenario: JavaScript without declarations

- **WHEN** no declaration is available for an included JavaScript component
- **THEN** the engine uses checker-inferred JavaScript and JSDoc semantics

### Requirement: CEM-based discovery records

Base declaration, member, attribute, event, slot, CSS part/property/state, inheritance, and documentation DTOs SHALL use the Custom Elements Manifest schema. TS7 identity, evidence, provenance, semantic references, and completeness SHALL remain separate extensions rather than parallel replacements for CEM fields.

#### Scenario: Declaration DTO

- **WHEN** the engine returns a discovered custom-element class
- **THEN** its base declaration and metadata conform to the CEM schema without containing TypeScript API objects

#### Scenario: Semantic extension

- **WHEN** a CEM member has an associated checker type
- **THEN** the snapshot-scoped semantic reference is attached separately from CEM `type.text`

### Requirement: Framework collection strategies

The engine SHALL separate framework recognition into strategies with built-in vanilla `HTMLElement` and Lit support. Strategies SHALL produce framework evidence and metadata while the checker remains the sole source of class, inheritance, member, and type semantics.

#### Scenario: Vanilla HTMLElement component

- **WHEN** a class extends `HTMLElement` directly or through a vanilla base class without using Lit
- **THEN** the vanilla strategy collects its registration and public metadata through checker-resolved inheritance

#### Scenario: Current or legacy Lit import

- **WHEN** a component derives from `LitElement` imported from `lit` or `lit-element`
- **THEN** the Lit strategy recognizes its framework metadata through the resolved class identity

#### Scenario: Multiple applicable strategies

- **WHEN** a Lit component is also an `HTMLElement` subclass
- **THEN** vanilla and Lit evidence compose without duplicating class semantics or replacing declaration-backed types

### Requirement: Registration and reactive metadata

The engine SHALL recognize supported literal global or direct custom `CustomElementRegistry.define`, `HTMLElementTagNameMap`, Lit custom-element decorators, reactive decorators or their compiled form, and static reactive-property configuration. It SHALL retain evidence and source ranges for each fact.

#### Scenario: Standard registration

- **WHEN** source registers a class with a literal tag name
- **THEN** the result links the tag, class declaration, and registration evidence

#### Scenario: Direct custom registry

- **WHEN** a source creates `new CustomElementRegistry()` and calls its `define` with a literal tag and component class
- **THEN** the result links the tag and class and records custom-registry scope plus registry declaration identity

#### Scenario: Attribute alias

- **WHEN** Lit reactive configuration maps a property to a different attribute name
- **THEN** the result retains the property, attribute alias, and configuration evidence separately from the declared type

#### Scenario: Vanilla observed attributes

- **WHEN** an `HTMLElement` subclass declares a static literal `observedAttributes` list and corresponding public accessors
- **THEN** the vanilla strategy links the attributes to checker-resolved members and retains their evidence

#### Scenario: Declaration-only tag mapping

- **WHEN** a declaration-only package provides `HTMLElementTagNameMap`
- **THEN** the engine resolves the tag and class without requiring JavaScript implementation analysis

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

### Requirement: Dependency public API boundary

Dependency collection SHALL be limited to consumer-facing component APIs. The engine MUST NOT analyze dependency render functions or provide analyzer diagnostics, hover, completion, or similar language features inside third-party dependency sources.

#### Scenario: Dependency with render logic

- **WHEN** an included dependency component contains render templates and internal implementation-only components
- **THEN** the engine collects its public API without analyzing those templates or registering implementation-only components merely because they are rendered

#### Scenario: Consumer uses dependency property

- **WHEN** project source consumes a collected dependency property
- **THEN** the dependency's declaration or JavaScript/JSDoc type remains available for consumer-side semantic operations

### Requirement: CEM-compatible JSDoc metadata

The engine SHALL collect `@attr`/`@attribute`, `@prop`/`@property`, `@part`/`@csspart`, `@slot`, `@cssprop`/`@cssproperty`, `@cssState`, `@fires`/`@event`, `@tag`/`@tagname`, `@summary`, `@internal`/`@ignore`, `@default`, and `@reflect`. Optional metadata MUST NOT affect semantic member completeness.

#### Scenario: Component and member documentation

- **WHEN** a component uses component, tag, summary, attribute, property, default, or reflection tags
- **THEN** the corresponding CEM fields retain the documented values and source identity

#### Scenario: CSS and content metadata

- **WHEN** a component declares CSS property, CSS state, shadow part, named slot, or default slot tags
- **THEN** the engine returns the corresponding CEM CSS and slot records without inspecting CSS or render implementations

#### Scenario: Internal member documentation

- **WHEN** a member is marked `@internal` or `@ignore`
- **THEN** it is omitted from public metadata even if its JavaScript visibility would otherwise make it public

#### Scenario: Inline event documentation

- **WHEN** a supported event dispatch has an adjacent JSDoc type, event name, or description
- **THEN** the engine combines that evidence with the dispatched event type without requiring class-level `@fires`

#### Scenario: Documentation type is not semantic evidence

- **WHEN** `@attr`, `@prop`, or inline event documentation contains type text
- **THEN** the text remains CEM documentation and does not replace a checker-resolved semantic type

#### Scenario: Missing optional documentation

- **WHEN** a component has no slot, event, or CSS metadata tags
- **THEN** the corresponding coverage is unknown or empty while semantic member collection remains complete

### Requirement: Explicit semantic completeness

The engine SHALL distinguish complete semantic collection from unresolved modules, missing required files, implicit `any`, error types, and unsupported syntax. Explicit `any` SHALL remain a valid checker type, and failures MUST NOT be hidden by display text or absent dependency diagnostics.

#### Scenario: Unresolved re-export with diagnostics disabled

- **WHEN** a JavaScript re-export cannot be resolved and `checkJs` is disabled
- **THEN** the engine reports incomplete collection even if TypeScript emits no dependency diagnostic

#### Scenario: Unresolved JSDoc type

- **WHEN** the checker returns an error type for a public member
- **THEN** the engine marks that member's semantics incomplete and does not present it as resolved

#### Scenario: Explicit any

- **WHEN** a resolved declaration explicitly declares `any`
- **THEN** the engine preserves the real checker type without classifying it as an unresolved failure

### Requirement: Structured unresolved module evidence

Discovery SHALL include the module specifier and importer file as structured evidence on each `unresolved-module` issue in eager and lazy results. It SHALL preserve the existing human-readable message, issue order, multiplicity and resolution behavior. It MUST NOT invent evidence for unrelated issues.

#### Scenario: Two missing imports from one file

- **WHEN** a consumer imports `./missing.js` and `virtual:missing` and neither resolves
- **THEN** each issue identifies its own specifier and the same importer without requiring message parsing
- **AND** the same evidence reaches the registry view in both modes

#### Scenario: A successor replaces a missing import

- **WHEN** an overlay changes one missing specifier and later removes that import
- **THEN** each successor reports the current unresolved imports and earlier results retain their original evidence
- **AND** the fallback counter remains independent of the issue evidence and contains no module names

### Requirement: Overlay source provenance

Every discovery result SHALL expose snapshot-level `containsOverlays` and `overlayFiles` metadata. A one-shot consumer SHALL be able to distinguish filesystem-only results from results influenced by unsaved content without receiving the overlay text.

#### Scenario: Filesystem-only result

- **WHEN** collection uses no overlays
- **THEN** the result reports `containsOverlays: false` and an empty overlay file list

#### Scenario: One-shot overlay result

- **WHEN** collection uses an unsaved source or dependency overlay
- **THEN** the result reports `containsOverlays: true` and identifies the affected file identities

### Requirement: Incremental unsaved updates

Unsaved overlays SHALL produce a new isolated discovery snapshot with selective invalidation. The engine SHALL reuse unaffected records, resolve successor semantic handles lazily, and preserve the old snapshot until it is disposed.

#### Scenario: Direct or transitive JavaScript edit

- **WHEN** an unsaved overlay changes a direct or transitive dependency member
- **THEN** the new snapshot exposes the update through exports and the old snapshot retains its original result

#### Scenario: Declaration edit in a dual package

- **WHEN** an unsaved declaration overlay changes a public property type
- **THEN** the new consumer-facing semantics use the new declaration type

#### Scenario: Implementation edit in a dual package

- **WHEN** only JavaScript implementation metadata changes
- **THEN** the new snapshot updates supplemented metadata without overriding declaration-backed types

#### Scenario: Unaffected component

- **WHEN** one component file changes
- **THEN** unaffected component records are structurally reused and their successor semantic types are not eagerly recomputed

#### Scenario: New or removed cross-file registration

- **WHEN** an overlay adds or removes a supported `define`, tag-map, decorator, or compiled-decorator registration in a file other than the class declaration
- **THEN** the successor collects or re-enriches the referenced class and adds, updates, or removes the corresponding component registration

### Requirement: Incremental module graph

The successor module graph SHALL retain unchanged per-file resolution edges and provenance, re-resolve changed importers and newly reachable modules, and exclude unreachable modules. Collection SHALL include every module new to the successor graph. Host-side graph reuse MUST NOT be presented as a guarantee that the TypeScript 7 program update itself is O(change).

#### Scenario: Newly reachable side-effect import

- **WHEN** an overlay adds a side-effect import of an existing but previously unreachable component module
- **THEN** the successor graph includes the new module and returns its registered component without requiring a re-export

#### Scenario: Unchanged importer

- **WHEN** all dependencies of an importer previously resolved to files and an overlay changes neither the importer nor its resolution inputs
- **THEN** the successor reuses the unchanged importer's resolution edges and does not resolve its module specifiers again

#### Scenario: Import removal prunes the graph

- **WHEN** an overlay removes the last reachable import of a component module
- **THEN** the successor excludes that module and its component unless another root or import still reaches it

### Requirement: Resolution input invalidation

External dependency edges SHALL record package manifests used during resolution. Relative CommonJS directory imports SHALL account for a possible package.json even when the file is absent. After any non-empty overlay update, unresolved dependencies SHALL be retried. An importer SHALL also be re-resolved when a recorded resolution input changes, even if its source text is unchanged.

#### Scenario: Missing import target is created

- **WHEN** an overlay creates the target of a previously unresolved import without editing the importer
- **THEN** the successor retries resolution, collects the newly reachable component, and removes the stale unresolved-module issue

#### Scenario: Package manifest changes

- **WHEN** an overlay changes a package manifest used by an unchanged importer
- **THEN** the successor re-resolves that importer and replaces the old target and component with the newly resolved target

#### Scenario: An overlay introduces a relative directory manifest

- **WHEN** an unchanged CommonJS consumer resolves require('./lib') through lib/index.js and an overlay adds lib/package.json with main pointing at ./other.js
- **THEN** eager and scoped lazy discovery resolve the new module, expose its registration and remove the previous registration unless another root or import still reaches it
- **AND** replacing and removing the overlay follow current resolution, including a return to the index fallback
- **AND** affected semantics and inherited documentation agree with fresh discovery, unrelated records retain identity, and previous views remain unchanged

#### Scenario: NodeNext ESM keeps directory import semantics

- **WHEN** a NodeNext ESM consumer imports the same relative directory before and after the manifest overlay
- **THEN** discovery does not introduce a CommonJS fallback and preserves unresolved import coverage

#### Scenario: An unchanged class has another registration site

- **WHEN** a manifest redirects registration of the same independently reachable class to a different tag or removes its final registration
- **THEN** both eager and enriched lazy results match fresh discovery for the current tag and registration evidence even when the class identifier stays the same

### Requirement: Deferred lazy initialization

A lazy-mode session SHALL perform no module-graph construction or component collection at creation time. The first scoped request SHALL trigger the work needed for that scope. Eager-mode sessions SHALL retain the verified one-shot initialization behavior.

#### Scenario: No work before the first request

- **WHEN** a lazy-mode session is created and no scoped request is made
- **THEN** no module graph or component collection is performed and no components are returned

#### Scenario: First request initializes the scope

- **WHEN** the first scoped request names project files
- **THEN** the engine builds the collection scope required by those files over the project-wide TypeScript program and registration index, and returns their reachable components

#### Scenario: Laziness scopes collection, not the program

- **WHEN** the first scoped request initializes a lazy session
- **THEN** the TypeScript program and registration index span the configured project, while member collection is limited to the active scope

#### Scenario: Eager mode unchanged

- **WHEN** an eager-mode session is created and collected
- **THEN** initialization and results match the verified one-shot contract

#### Scenario: Empty scope stays uninitialized

- **WHEN** a scoped request names no files and no scope is active
- **THEN** no snapshot or index is constructed and the result is empty

### Requirement: Scoped roots and incremental scope extension

Lazy collection SHALL start from a caller-supplied file subset and include its component-relevant semantic closure. Extending the scope SHALL add newly reached modules and records without rebuilding unaffected records, and SHALL NOT seed unreferenced packages.

#### Scenario: Opened-file scope reaches dependencies

- **WHEN** the scope names a consumer file that imports a dependency component
- **THEN** the dependency component is discovered without its file being opened

#### Scenario: Scope extension reuses records

- **WHEN** another file is added to the active scope
- **THEN** previously collected unaffected records are structurally reused

#### Scenario: Unreferenced package excluded

- **WHEN** an installed package is neither a project root nor reached by the project import closure
- **THEN** the package is not included in the TypeScript program and its components are not added

### Requirement: Project-wide registration index

The engine SHALL maintain a syntactic index of supported registrations, tag-map entries, and decorators across the project file set and its import closure without collecting member types. The index SHALL make cross-file registrations and unopened dependency components discoverable and SHALL refresh on overlays. Entries without semantic enrichment SHALL report `not-collected` capabilities.

#### Scenario: Cross-file registration discoverable

- **WHEN** a component class is registered in a file outside the active scope
- **THEN** the index links the tag to the class and the component becomes discoverable

#### Scenario: Unenriched entry is unknown

- **WHEN** an indexed component has not been semantically enriched
- **THEN** its semantic capabilities are `not-collected`, never complete

#### Scenario: Index refresh on overlay

- **WHEN** an overlay adds or removes a supported registration
- **THEN** the successor generation's index reflects the change

#### Scenario: Dependency reached only from an out-of-scope root

- **WHEN** a project root outside the active scope imports and registers a dependency component
- **THEN** the index includes that component with its declaration provenance and package identity, and enrichment can collect its semantics

### Requirement: On-demand semantic enrichment

The engine SHALL enrich indexed components with checker-backed class semantics per component on request, using the current project and snapshot, and SHALL record per-capability completeness at enrichment time. Eager mode SHALL continue to collect all components in one pass.

#### Scenario: Enrich on request

- **WHEN** a consumer requests semantics for an indexed component
- **THEN** the engine returns checker-derived members and per-capability completeness for that component

#### Scenario: Unrequested semantics stay unknown

- **WHEN** no enrichment is requested for an indexed component
- **THEN** its semantic capabilities remain `not-collected`

### Requirement: On-demand type resolution

In lazy mode the registry SHALL store identity, evidence, and framework metadata without eagerly materialized type text. Semantic types SHALL resolve from the current snapshot's checker at query time, and type text SHALL materialize on request or at serialization. Assignability SHALL keep the same-project and same-snapshot invariant.

#### Scenario: Live type query after an overlay

- **WHEN** a consumer queries a member type after an overlay update
- **THEN** the resolved type reflects the current snapshot

#### Scenario: Serialization materializes text

- **WHEN** a lazy-mode result is serialized for CLI or manifest output
- **THEN** type text is materialized from the current snapshot

#### Scenario: Cross-snapshot rejection preserved

- **WHEN** a semantic reference from another project or snapshot is supplied
- **THEN** the operation is rejected instead of mixing checker handles

### Requirement: Candidate pre-filter

Full member semantics SHALL be collected only for checker-confirmed component candidates in both modes. The pre-filter SHALL preserve the discovered component set of unfiltered collection.

#### Scenario: Non-component skipped

- **WHEN** an exported class is not a framework component candidate
- **THEN** its full member semantics are not collected

#### Scenario: Component set preserved

- **WHEN** the same project is collected with and without the pre-filter
- **THEN** the discovered component records are equivalent

### Requirement: Scoped incremental updates

Lazy-mode overlay updates SHALL apply the verified incremental-update, module-graph, and resolution-input guarantees within the active scope. A scoped update SHALL still invalidate in-scope records that depend on changed out-of-scope files, and SHALL NOT enrich records outside the active scope.

#### Scenario: Scoped edit updates affected records

- **WHEN** an overlay changes a file inside the active scope
- **THEN** affected in-scope records update and unaffected in-scope records are structurally reused

#### Scenario: Out-of-scope dependency still invalidates

- **WHEN** an overlay changes an out-of-scope base class of an in-scope component
- **THEN** the dependent in-scope component updates while unrelated in-scope records are reused

#### Scenario: Stale references of invalidated records are rejected

- **WHEN** an overlay invalidates an enriched record whose member type changed
- **THEN** a previously issued reference for that record is rejected and the caller must re-query

#### Scenario: Reused record references survive

- **WHEN** an overlay leaves an enriched record structurally reused
- **THEN** a previously issued reference for that record resolves through the successor snapshot

### Requirement: Bounded snapshot retention

Sessions SHALL support an explicit retention bound for retained snapshots. Without a bound, retention SHALL preserve the verified default behavior. Disposal SHALL release current and retained native resources according to session ownership.

#### Scenario: Bound honored

- **WHEN** a retention bound is configured and more updates occur than the bound allows
- **THEN** no more previous snapshots than the bound are retained

#### Scenario: Default unchanged

- **WHEN** no retention bound is configured
- **THEN** retention and disposal match the verified default behavior

### Requirement: Generation identity

Each result SHALL carry a monotonically increasing session generation identity in addition to snapshot identity so hosts can discard stale results. Generation identity SHALL NOT replace project and snapshot validation for semantic operations.

#### Scenario: Generations increase

- **WHEN** two successive updates complete
- **THEN** their results carry increasing generation identities

#### Scenario: Staleness remains host policy

- **WHEN** a host discards an older generation's result
- **THEN** semantic operations still validate project and snapshot identity independently

### Requirement: Inherited class-level documentation

The engine SHALL merge class-level JSDoc metadata — events, slots, CSS parts/properties/states, and summary — from checker-resolved base classes into derived component records at collection or enrichment time. Subclass documentation SHALL take precedence over base documentation, declaration authority SHALL be preserved, and the engine SHALL record which base declaration supplied inherited documentation. Render implementations MUST NOT be inspected for this metadata.

#### Scenario: Dependency base events

- **WHEN** a registered component inherits from a dependency base class whose declarations document `@fires` events
- **THEN** the component record includes those events with evidence identifying the base declaration

#### Scenario: Local base slots and CSS metadata

- **WHEN** a vanilla base class documents `@slot`, `@csspart`, or `@cssprop` and a registered subclass inherits from it
- **THEN** the subclass record includes the inherited slot and CSS metadata without inspecting either render implementation

#### Scenario: Subclass documentation precedence

- **WHEN** both a base class and a subclass document the same event or slot name
- **THEN** the subclass documentation wins and the base fact does not duplicate it

#### Scenario: Declaration base authority

- **WHEN** a dependency base class has both declarations and JavaScript with differing documentation
- **THEN** inherited metadata follows the declaration documentation and no implementation-consistency conflict is invented

#### Scenario: Base class stays a non-component

- **WHEN** an unregistered base class contributes inherited documentation
- **THEN** it does not become a standalone component record solely because its metadata was inherited

### Requirement: Superclass declaration provenance

Superclass references SHALL carry the canonical package name when the checker-resolved base class belongs to a dependency package, and the declaration module path when it belongs to another module; dependency bases SHALL carry both. Local bases SHALL carry module identity without a package name, and built-in bases SHALL carry only the class name without fabricated package or module identity.

#### Scenario: Dependency superclass

- **WHEN** a component's checker-resolved base class is declared in a dependency package
- **THEN** the superclass reference includes the canonical package name and the declaration module path alongside the class name

#### Scenario: Dependency base through a relative import

- **WHEN** a component's base class is imported through a relative specifier inside a dependency package
- **THEN** the superclass reference still includes the dependency's canonical package name and declaration module path, resolved through the checker rather than the import specifier form

#### Scenario: Local superclass

- **WHEN** a component extends a base class declared in another project module
- **THEN** the superclass reference includes the module identity without a package name

#### Scenario: Same-module superclass

- **WHEN** a component extends a base class declared in the same module
- **THEN** the superclass reference includes that module's path without a package name

#### Scenario: Built-in superclass

- **WHEN** a component extends `HTMLElement` directly
- **THEN** the superclass reference carries the class name without a fabricated package or module identity

### Requirement: Base-documentation caching

The engine SHALL cache base-class documentation within a discovery session as isolated per-class entries keyed by declaration identity, each holding the class's own documentation fragment and a base-link stored as declaration identity rather than merged base data. Collection SHALL follow cached links and re-merge each time. The cache SHALL be intra-session and SHALL preserve declaration authority and the current-snapshot boundary.

#### Scenario: Shared base reused across components

- **WHEN** multiple components inherit a common base chain within one session
- **THEN** each distinct base class is resolved once and reused for the other components, rather than re-resolved per component

#### Scenario: Own-file invalidation propagates through links

- **WHEN** a base class's own file changes and the session updates
- **THEN** only that base's cached entry is invalidated, dependent components refresh their inherited documentation through their retained base-links, and subclass entries whose own files are unchanged are not re-resolved

#### Scenario: Concurrent misses coalesce

- **WHEN** several components sharing a base are collected or enriched concurrently and all miss that base's entry
- **THEN** a single resolution is issued and the concurrent walks await it, rather than each issuing its own checker resolution

#### Scenario: Stale in-flight resolution is rejected

- **WHEN** a base entry is invalidated or the snapshot changes while its resolution is in flight
- **THEN** the completing resolution is discarded rather than cached as fresh, and a subsequent collection resolves against the current snapshot

#### Scenario: Failed resolution is retryable

- **WHEN** a base resolution fails
- **THEN** its in-flight promise is evicted so a later collection can retry rather than reusing a cached failure

#### Scenario: Declaration authority preserved through the cache

- **WHEN** a cached base class has both declarations and JavaScript with differing documentation
- **THEN** cached and refreshed inherited metadata follow the authoritative declaration, consistent with uncached collection

### Requirement: Configured project-reference preservation

Consumer discovery SHALL preserve parsed project references in its synthetic programs so TypeScript source redirection applies in eager and lazy modes. Generated declaration output SHALL NOT be required for referenced source analysis.

#### Scenario: Referenced output import redirects to source

- **WHEN** a consumer project references a composite project and imports a component through that project's configured output path
- **THEN** discovery resolves the referenced source declaration and collects the component without requiring the output file to exist

#### Scenario: Unsaved referenced-source change

- **WHEN** an overlay changes a public member type in a referenced project's source
- **THEN** the successor result exposes the updated type and the previous snapshot retains its original result

#### Scenario: Lazy referenced-source enrichment

- **WHEN** a lazy consumer scope reaches a component through a project-reference output import and enriches it
- **THEN** enrichment uses the redirected source declaration and the current snapshot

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

### Requirement: Explicit overlay removal

Sessions SHALL remove named unsaved overlays without requiring replacement text. Removal SHALL restore the configured virtual or filesystem content and update snapshot overlay provenance.

#### Scenario: Last overlay removed

- **WHEN** a session removes its only overlay
- **THEN** the successor uses the original configured content and reports `containsOverlays: false` with no removed file in `overlayFiles`

#### Scenario: One of several overlays removed

- **WHEN** one overlay is removed while others remain
- **THEN** only that file returns to configured content and the remaining overlay identities stay visible

#### Scenario: Lazy overlay removal

- **WHEN** an overlay is removed in lazy mode with an active scope
- **THEN** affected in-scope records refresh from configured content without enriching out-of-scope records

### Requirement: Opt-in discovery timing

Sessions SHALL expose serializable TypeScript 7 timing metrics only when instrumentation is enabled, including request counts, round-trip/server/transport timing, IPC byte counts, and node-materialization totals. Reset SHALL clear client and server measurement history. Instrumented discovery results SHALL expose the number of checker fallbacks performed while building their backing module graphs; uninstrumented results SHALL omit that count and SHALL NOT increment its counter.

#### Scenario: Instrumentation disabled by default

- **WHEN** a session is created without timing instrumentation
- **THEN** its metrics report disabled collection and zeroed totals

#### Scenario: Instrumented collection

- **WHEN** an instrumented session performs collection
- **THEN** its metrics contain serializable nonzero request and IPC measurements without TypeScript handles or overlay text

#### Scenario: Timing reset

- **WHEN** an instrumented session resets its timing history
- **THEN** subsequent metrics count only requests made after the reset, apart from the documented timing retrieval request itself

#### Scenario: Project-reference fallback is counted

- **WHEN** an instrumented session resolves a referenced output import through the checker fallback
- **THEN** its result reports a positive module-resolution fallback count without module specifiers or source text

#### Scenario: Fallback counting is disabled

- **WHEN** a session without instrumentation resolves the same import
- **THEN** its result omits the module-resolution fallback count and performs no fallback-count increments

### Requirement: Declared-type anomaly regression evidence

The engine SHALL retain executable evidence that property semantics use verified symbol/location-based checker operations rather than the anomalous `getDeclaredTypeOfSymbol` path on the pinned TypeScript version.

#### Scenario: Referenced property type remains correct

- **WHEN** the regression fixture resolves a referenced component property whose declared-type shortcut returns an anomalous result
- **THEN** the engine still returns the real property type before and after an unsaved referenced-source update

### Requirement: Reproducible host-policy measurements

The change SHALL provide a reproducible probe and report covering cold/warm operation latency, JavaScript and native memory, request counts, and IPC for selected eager/lazy fixtures, with explicit preliminary non-gating budgets and environment details.

#### Scenario: Measurement report

- **WHEN** the documented probe is run on the pinned runtime and fixture
- **THEN** it emits comparable operation metrics and the report distinguishes measured baselines, preliminary budgets, and unverified representative-project performance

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

### Requirement: Bounded ordered semantic collection

The engine SHALL collect independent discovery inputs, class members and method parameters in bounded groups within one snapshot. It SHALL preserve checker order for visible members, parameters and their issues, including when display types are deferred.

#### Scenario: Mixed members resolve in different orders

- **WHEN** a class has inherited fields, hidden members and methods with multiple parameters
- **THEN** the declaration and semantic entries retain the same visible member order
- **AND** parameter flags, issues and available type references correspond to their original inputs

#### Scenario: A checker operation fails

- **WHEN** multiple operations in a group fail
- **THEN** the collector waits for all started operations in that group and reports the first failure in input order
- **AND** no later group is started

#### Scenario: Discovery completes out of order

- **WHEN** independent files, exports and registrations resolve in different orders
- **THEN** component order, canonical declarations, provenance and diagnostics match ordered traversal
- **AND** lazy scope and enrichment retain their existing completeness boundaries

#### Scenario: A registration changes in a lazy session

- **WHEN** an overlay renames a registered tag, shifts a later registration or changes its target
- **THEN** the ordered index matches a fresh scan including cross-file registrations, JSDoc precedence and evidence ranges
- **AND** the previous view stays unchanged and affected enrichment is invalidated

#### Scenario: Concurrent registrations share a checker type

- **WHEN** separate members share a native type in one group
- **THEN** read, write and signature origins retain their own references and successor eligibility

#### Scenario: A group outlives cancellation or replacement

- **WHEN** a caller cancels an operation before publication or a new snapshot replaces an active reader
- **THEN** started work drains against its captured snapshot and cannot publish stale results
- **AND** a later live operation can retry

### Requirement: Embedded discovery on a server-owned project

Embedded discovery SHALL support a final project program supplied by its context owner from a synchronized language-server snapshot. It SHALL preserve the project's membership, references and source evidence. It MUST NOT launch another compiler, write to the server's document state or require an editor dependency. The existing self-managed and spawned embedded paths SHALL retain their behavior.

#### Scenario: Discovery and template analysis see the same program

- **WHEN** a scoped consumer uses an unsaved referenced component and an imported declaration from a dependency
- **THEN** discovery exposes available public members and provenance from the supplied project and all semantic references resolve against the same final program used for expression checks
- **AND** no dependency template becomes an analysis input solely because its API was discovered

#### Scenario: Required graph evidence is unavailable

- **WHEN** discovery needs additional roots or a referenced program that the owner cannot supply consistently within the selected server project
- **THEN** it reports incomplete evidence or fails preparation without publishing a substitute program or a partially rebuilt view
- **AND** neither the user's server project nor another resident session is mutated

#### Scenario: A synchronized successor changes membership

- **WHEN** a consumer removes the last import of a dependency or a referenced member changes in a later server snapshot
- **THEN** the successor reflects the current graph and changed public metadata without retaining artificial roots or consulting stale checker handles

#### Scenario: Owner releases a server snapshot

- **WHEN** an embedded discovery session detaches while a snapshot is leased by a pending operation
- **THEN** discovery stops new work and releases its own resources once, leaving the owner responsible for draining readers and releasing the snapshot

### Requirement: Effective Lit attribute names

Discovery SHALL apply Lit's default lowercasing only to reactive properties with an implicit or enabled attribute. It SHALL preserve exact explicit names and JavaScript property names. Decorators, supported compiled decorators and literal static property fields or getters SHALL give equivalent results for equivalent configuration.

#### Scenario: Implicit and enabled names

- **WHEN** a reactive `readOnly` has no attribute option or sets `attribute: true`
- **THEN** the CEM field `readOnly` points to `readonly` and exactly one corresponding attribute points back to `readOnly`
- **AND** reflection evidence stays attached to the original property

#### Scenario: Explicit attribute name

- **WHEN** `readOnly` has `attribute: 'is-read-only'`
- **THEN** its only reactive attribute is `is-read-only` with the configured spelling and the backing property remains `readOnly`

#### Scenario: Explicit name equals the lowercase default

- **WHEN** `readOnly` has `attribute: 'readonly'`
- **THEN** exactly one `readonly` attribute maps to `readOnly` and its evidence identifies the explicit option
- **AND** discovery adds no implicit `readOnly` attribute

#### Scenario: Disabled attribute or internal state

- **WHEN** a subclass sets `attribute: false`, uses `@state` or specifies `state: true` for a previously mapped property
- **THEN** the derived field has no reactive attribute and neither the inherited alias nor a default mapping survives

#### Scenario: Inherited metadata from a dependency

- **WHEN** an included package declares an inherited property in a declaration file and supplies its reactive options in the matching implementation
- **THEN** the derived component exposes the effective mapping with implementation provenance and the declaration supplies the member and checker type
- **AND** a subclass declaration that can override the member takes precedence even when its options are unresolved

#### Scenario: Missing evidence

- **WHEN** a declaration-only dependency exposes a camel-case property without any reactive or attribute evidence
- **THEN** discovery does not infer a corresponding attribute or invent conversion defaults
- **AND** explicit vanilla observed names and documented names remain unchanged

### Requirement: Scope of uncertain reactive configuration

Discovery SHALL respect the order and scope of configuration writes. A nearer unresolved override SHALL suppress every reactive mapping it could replace. While the effective mapping remains uncertain, discovery SHALL report incomplete attribute coverage at the responsible location and expose neither an inherited alias nor a guessed default for that member. Proven independent mappings and checker-backed member types SHALL remain available.

#### Scenario: A named subclass override has unresolved options

- **WHEN** a base maps `readOnly` to `base-read-only` and a subclass redeclares it with `@property(options)` whose options cannot be resolved
- **THEN** the derived record reports incomplete attribute coverage at the subclass `options` expression and exposes neither `base-read-only` nor `readonly` for that property
- **AND** the base record and the mapping of an unrelated property remain intact

#### Scenario: An unknown write inside one member's options

- **WHEN** a computed key or spread inside the options for `readOnly` may change `attribute` or `state`
- **THEN** only that member's potentially overwritten facts become uncertain
- **AND** a later explicit `attribute` alone cannot prove an enabled mapping while `state` is still unknown
- **AND** later explicit writes proving `state: false` and `attribute: 'final-name'` restore that mapping

#### Scenario: An unknown write in the subclass property map

- **WHEN** an unresolved computed key or general spread in `static properties` can replace inherited `readOnly` and an earlier local `labelText` entry, followed by a literal `labelText` entry with `attribute: 'final-label'`
- **THEN** discovery suppresses the inherited and earlier local mappings, exposes only `final-label` for `labelText` and leaves `readOnly` unresolved
- **AND** the issue identifies the computed key or spread and proven unaffected mappings survive

#### Scenario: A known superclass property spread respects write order

- **WHEN** a supported `...super.properties` supplies a known `readOnly` configuration and the subclass also writes a literal configuration for that key
- **THEN** the later write determines the mapping in either order and the known spread alone causes no uncertainty
- **AND** the spread restores only keys actually present in the superclass property map

### Requirement: Conversion options and declared property types

Discovery SHALL retain explicit Lit `type` and `converter` evidence with the member, configuration origin and option source ranges. It SHALL distinguish known references and inline forms from unresolved values without executing user code. The checker SHALL remain the sole authority for read types, write types and assignability.

#### Scenario: Conversion through String preserves a declared union

- **WHEN** a Lit property typed as `'compact' | 'full'` specifies `type: String` and a custom converter
- **THEN** discovery exposes both options independently of the union
- **AND** same-snapshot property writes accept `'compact'` and reject `'other'`

#### Scenario: JavaScript-only union

- **WHEN** an imported JavaScript-only component declares the same union through JSDoc
- **THEN** checker-backed queries preserve both alternatives and reject an out-of-union write without requiring a manifest, declarations or edits to the consumer configuration

#### Scenario: Converter forms and uncertainty

- **WHEN** a supported property specifies a named converter, inline function, object with conversion methods or computed converter value
- **THEN** the result records the reference, inline form and available conversion directions, or explicit uncertainty with evidence as applicable
- **AND** a shadowed constructor name alone never proves a built-in conversion and no converter body is evaluated

#### Scenario: Configuration changes across snapshots

- **WHEN** an overlay changes only a base or dependency implementation's options and is subsequently removed
- **THEN** eager collection and lazy enrichment expose the updated and restored evidence and mappings in the corresponding snapshots
- **AND** retained views preserve their own evidence and unrelated component records remain eligible for reuse

### Requirement: Identifier evidence for named declarations

Discovery SHALL provide full declaration spans and exact identifier spans for supported named component classes, public fields, accessors and methods. Both spans SHALL use original UTF-16 offsets in the same authoritative source. Missing identifier evidence MUST remain explicit without changing component identity or exposing native nodes.

#### Scenario: Decorators, modifiers and type syntax

- **WHEN** a decorated class includes a decorated optional field, a named accessor and a public async method
- **THEN** each full span includes its own decorators, modifiers and declaration body or terminator as present in syntax
- **AND** each identifier span selects only its declared name, including when a decorator or comment repeats that name

#### Scenario: Authority across modules

- **WHEN** a component is re-exported under an alias or its registration comes from JavaScript paired with a declaration file
- **THEN** the class and member spans point into the canonical declarations and never into the registration string, export alias or supplementary implementation
- **AND** a supported JavaScript-only declaration can supply its own source spans

#### Scenario: Unavailable name and changed offsets

- **WHEN** no single declared identifier can be proven, including an anonymous class with only a registration name
- **THEN** no substitute identifier is derived from the first text match or the declaration start
- **WHEN** a later snapshot shifts a named declaration without changing its identity
- **THEN** eager and lazy collection both return updated spans matching fresh discovery and the prior immutable spans remain unchanged

### Requirement: Source locations for documented HTML APIs

Discovery SHALL retain the exact UTF-16 name and enclosing tag ranges of supported named component JSDoc, with declaring class provenance. It SHALL retain the literal name range of supported instance dispatches separately from checker evidence.

#### Scenario: An optional attribute and a typed event

- **WHEN** a tag contains a balanced type, a bracketed name with a default or a description repeating the name
- **THEN** the selection excludes brackets, defaults, type and description, including after non-BMP text or CRLF
- **AND** changing the base file refreshes inherited positions without mutating earlier snapshots

### Requirement: Incremental discovery across supplied programs

Within one server project lifetime, lazy discovery SHALL carry verified resolution edges, registration evidence and unaffected records into a synchronized successor. It SHALL preserve the object identity and enrichment of unaffected records. A new snapshot identifier or a change in open consumers alone MUST NOT force full discovery. The supplied program remains authoritative for membership and semantics.

#### Scenario: Another consumer joins the scope

- **WHEN** A uses a button and an input, their records are enriched, and B in the same configured program opens using the button and a table
- **THEN** the button and input keep their record identities and enrichment while the table can be enriched on demand
- **AND** unchanged registration evidence and resolution edges survive without rebuilding the project index or recollecting the two classes
- **AND** a registration in an unopened module remains discoverable without a local import

#### Scenario: Only template content changes

- **WHEN** a later supplied snapshot changes a binding value in A without changing declarations, registrations, resolution inputs or dependency relationships
- **THEN** the new binding is checked against the new program while unrelated enriched records retain identity
- **AND** discovery reuses the unchanged graph edges and registration facts without a full indexing pass

#### Scenario: A base or referenced source changes

- **WHEN** a base class or a referenced project's property changes from number to string while the consumer remains unchanged
- **THEN** dependent records and inherited evidence refresh, independent records are reused and the old view retains its original data
- **AND** the updated result agrees with fresh discovery on equivalent inputs for registrations, provenance, coverage and queried member semantics

#### Scenario: Cross-file registration changes without a class edit

- **WHEN** a separate module adds, moves, redirects or removes a registration for an unchanged class
- **THEN** the successor reflects the current tags, targets and ranges, invalidates the affected evidence and preserves independent records
- **AND** removing the final path to a dependency drops its unreachable records even if a previous scope reached it

### Requirement: Evidence for server discovery reuse

The engine SHALL account for changes outside open files, including changes to membership and resolution. It SHALL invalidate affected evidence even when importer text is unchanged. When the evidence cannot establish safe reuse, discovery MUST rebuild the uncertain portion or perform fresh discovery on the canonical program. If that program cannot support the required analysis, the existing incomplete-evidence and failure rules apply.

#### Scenario: An unchanged importer changes meaning

- **WHEN** an import becomes resolvable, resolves to another declaration or loses an ambient declaration between supplied programs
- **THEN** the resulting edges, issues and component set match fresh discovery, including when both possible targets were already program members

#### Scenario: Insufficient evidence for a fast update

- **WHEN** configuration, reference redirection, global declarations or unavailable source evidence prevent the engine from isolating affected records
- **THEN** it discards unverified reuse and obtains current evidence or reports the gap without substituting a program or modifying the server
- **AND** opening B and the proven template-only edit above still exercise structural reuse on the supported editor fixture

#### Scenario: Reused and changed members once had the same type

- **WHEN** two members initially have the same checker type and only one record survives a supplied-program transition
- **THEN** only explicitly eligible read, write and signature references for the retained record resolve lazily through the new checker
- **AND** no member type is fetched solely to register a successor and stale expressions, invalidated members and foreign references are rejected

### Requirement: Declaration-backed dependency evidence

Discovery SHALL supplement missing registration and framework facts for a declaration-backed component without changing the consumer's TypeScript program, starting a resident dependency project, comparing implementation shape or replacing canonical types. It SHALL require a unique package and owner association for each supplemental fact.

#### Scenario: An inherited member comes through a linked export

- **WHEN** a linked package exposes a class through a renamed export and a constructor intersection has one verified declaring base
- **THEN** discovery associates the base's verified attribute alias with its declared member even when the base has no tag
- **AND** an identically named field of another package instance supplies no evidence

#### Scenario: The author edits unbuilt source

- **WHEN** the original file pointed to by a declaration map adds a field or renames an attribute while the installed artifacts stay unchanged
- **THEN** the consumer retains the installed metadata and canonical declarations without importing the authoring file

### Requirement: Optional manifest evidence by fact

Discovery SHALL use supported local Custom Elements Manifests to supplement explicit public metadata. It SHALL validate the manifest's applicability to the resolved dependency and keep provenance for each accepted fact. Omissions MUST NOT disprove independent facts or establish complete coverage.

#### Scenario: A declaration-only install includes an explicit mapping

- **WHEN** a supported package manifest maps `appearance` to a uniquely resolved declared `variant` and resolution proves there is no installed implementation or contrary evidence
- **THEN** discovery exposes the mapping with manifest provenance and leaves unspecified conversion unknown
- **AND** linked documentation remains available without an issue for the absence of JS alone
- **AND** neither manifest type text nor an unmatched member creates a TypeScript member or type

#### Scenario: An installed implementation cannot verify a CEM-only alias

- **WHEN** the same manifest and declaration are paired with unsupported decorator output, opaque or malformed JS, a denied read or an exhausted resource budget
- **THEN** discovery accepts the independently validated unique `appearance` binding with manifest provenance, leaves unsupported conversion unknown and reports remaining gaps in coverage
- **AND** the property's type, documentation and canonical ranges survive independently
- **AND** an inability to establish whether a runtime candidate exists cannot be treated as proof of absence

#### Scenario: The name is proven independently of conversion

- **WHEN** the implementation verifies `appearance` but the inbound converter cannot be resolved
- **THEN** the mapping remains confirmed with its owner and documentation
- **AND** missing conversion evidence alone does not mark the name unresolved

#### Scenario: A partial or inaccessible manifest

- **WHEN** a manifest omits an accessor alias, is missing at an advertised location, is malformed or has an unsupported schema
- **THEN** independent declarations and confirmed documentation remain available
- **AND** a supported installed implementation can still supply the missing alias

#### Scenario: Explicit names are independently applicable

- **WHEN** installed JS proves one rename and a state or disabled field but cannot establish a third binding on an inherited field
- **THEN** only the verified rename and the unique applicable manifest mapping for the third field survive, with their respective origins
- **AND** ambiguous owners, invalid manifests, mismatched package instances, competing names and unsupported guesses from a bare property provide no binding
- **AND** module paths and local inherited references must identify the installed module within that package, so an unmatched source path cannot authorize a fact or discard a valid sibling

#### Scenario: A base is imported through a public package subpath

- **WHEN** the installed derived declaration extends a class imported from another package through an exports subpath, even if the application imports only the derived package
- **THEN** discovery follows the TS7 resolution edge of that declaration and the corresponding installed package conditions to the runtime and manifest of the selected base
- **AND** missing or stale manifest superclass references cannot redirect this edge, and another installed copy cannot supply the facts
- **AND** recovery respects local path, access, size, cycle and depth limits even if JavaScript cannot be read

#### Scenario: An override has unresolved options

- **WHEN** an opaque helper on the declaring base leaves its CEM alias usable but a nearer class has a proven configuration write whose unresolved options can replace that mapping
- **THEN** the inherited alias and guessed default are withheld with incomplete coverage, preserving independent fields and the canonical property type

#### Scenario: An unresolved same-owner option provides no verified name

- **WHEN** the declaring class itself has an unresolved option or opaque property map and the validated manifest identifies its own field
- **THEN** the name is usable without promising unsupported conversion, subject to nearer overrides and independent conflicts

#### Scenario: Different paths to the same declaring base

- **WHEN** one barrel cannot establish the base runtime but another entry proves it, or different module conditions share a declaration
- **THEN** import order cannot suppress a verified binding, and each declaring import uses its own TS7 resolution mode
- **AND** a package-local inherited reference cannot cross into another package even if the package is installed in a nested directory

### Requirement: Verified local implementation metadata

Discovery SHALL validate field-linked JSDoc and manifest bindings against current installed configuration. A verified effective mapping SHALL displace contrary bindings for the same field. It SHALL bound local reads by the resolved dependency and owner paths. It MUST NOT execute code, fetch remote resources, follow untrusted path escapes or analyze dependency templates.

#### Scenario: A compiled decorator has a verified origin

- **WHEN** the matching runtime export uses a supported compiled decorator with an aliased Lit import, verified helper, unique prototype receiver and literal field
- **THEN** discovery recovers the effective name and separately records available type, state, reflection and converter options
- **AND** it preserves the declared type even when the Lit conversion option differs

#### Scenario: A JS-only rename displaces field documentation

- **WHEN** the declaration retains `@attr appearance` on `variant` while the verified installed alias changes to `variant-name`
- **THEN** discovery exposes only `variant-name` for that field and keeps the original description and source ranges as documentation
- **AND** a separately documented attribute with no proven field remains available

#### Scenario: Supplemental decorators establish default names

- **WHEN** a package declares `readOnly: boolean` and compiled JS verifies either `@property()` or `@property({attribute: true})`
- **THEN** exactly one attribute `readonly` identifies the original `readOnly` field and its declared boolean type
- **AND** the JS property spelling is never added as a second attribute

#### Scenario: Explicit alias and declaration-only controls

- **WHEN** the verified configuration explicitly sets `attribute: 'isReadOnly'`
- **THEN** only `isReadOnly` is exposed for that field with its exact case
- **AND** the equivalent declaration alone without any mapping evidence supplies neither the explicit alias nor an implicit attribute

#### Scenario: A misleading match cannot establish ownership

- **WHEN** a candidate has a shadowed import, lookalike decorator, unsupported helper, ambiguous mixin class, mismatched export condition or only a matching file stem
- **THEN** discovery withholds the unsupported fact and retains independently proven facts

#### Scenario: A static or runtime declaration supplies a public fact

- **WHEN** a verified implementation contains supported literal static Lit properties, an observed attribute with an eligible accessor or a supported registration
- **THEN** the corresponding framework or registration evidence follows existing precedence and eligibility rules
- **AND** a dispatch outside the consumer program supplies no checker-backed event type

#### Scenario: An artifact cannot be read safely

- **WHEN** an input is remote, escapes the permitted package boundary, violates host trust, cycles or exceeds the supported resource budget
- **THEN** discovery stops that lookup without evaluating dependency code or discarding unrelated results

### Requirement: Isolated checker-backed metadata

Discovery SHALL use its framework strategies in a bounded temporary JS Program. Generic recovery SHALL remain independent of concrete strategies. No implementation types or snapshot handles may enter consumer records.

#### Scenario: An installed module imports named decorators

- **WHEN** a JS source or supported compiled helper uses renamed imports of property and state with no framework declarations in the isolated Program
- **THEN** the Lit strategy checks the exact import module and local checker symbols, recognizes the public mapping and excludes state
- **AND** shadowed or unrelated imports and a shared unknown alias target cannot establish a mapping

#### Scenario: Registration is separate from the class

- **WHEN** a reachable bootstrap module registers an imported class or a declaration-only package supplies a unique CEM tag or definition export
- **THEN** the registration targets the verified canonical declaration without requiring a tag map
- **AND** removal of that evidence removes the registration unless independent evidence survives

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

### Requirement: Static template edits in component methods

For a supplied project, discovery SHALL reuse the verified registration index and recovered dependency facts across a proven static tag or event edit inside a method returning a tagged template, including with unchanged substitutions and a global tag map. It MUST preserve canonical semantics and evidence ranges.

#### Scenario: An edit shifts later declarations

- **WHEN** a user inserts or removes characters in a static tag or event in such a method, changing the offsets of a following registration and declaration
- **THEN** the successor agrees with fresh discovery, including UTF-16 declaration, identifier, registration and navigation ranges
- **AND** unrelated enriched dependency records retain identity without a full indexing pass or reparsing unchanged packaged JS
- **AND** the previous view retains its original ranges

#### Scenario: A second input or the program changes

- **WHEN** an edit also changes registration logic, expressions, global declarations, imports, resolution, configuration, membership or supplemental metadata
- **THEN** discovery invalidates affected facts or falls back to fresh discovery and exposes only validated current results
- **AND** cancellation cannot publish partial evidence

### Requirement: Conservative cold registration indexing

Lazy discovery SHALL avoid transferring full syntax for proven declaration leaves during project-wide indexing while retaining the complete canonical program, module identity, edge closure, provenance and checker access. A file name, size, extension or disk reread alone MUST NOT be sufficient evidence.

#### Scenario: An unselected root imports large declarations

- **WHEN** a configured project contains a large independent declaration namespace with no discovery contributions or outgoing imports
- **THEN** the host can avoid its AST for graph construction and registration scans when it supplies the exact validated contents to the same TS7 program
- **AND** the declaration remains usable by the checker for the selected consumer and on-demand semantic queries

#### Scenario: Unopened registration and uncertain syntax

- **WHEN** an unselected module supplies a decorator, definition, global tag map, declaration evidence, dependency re-export, or an import that could reach one
- **THEN** discovery retains the same indexed registrations, issues, package and declaration targets as the complete scan
- **AND** uncertain syntax, unavailable input identity or a possible contribution falls back to ordinary discovery

#### Scenario: Changes and supplied projects

- **WHEN** an overlay changes or restores a candidate, a reference redirects it or a supplied server project contains unsaved text
- **THEN** only evidence valid for that build is used and the next committed view agrees with fresh discovery
- **AND** cancelled or superseded work leaves the published generation intact, and no supplemental program or scope reduction is used for screening

#### Scenario: An independent registration survives screening and enrichment

- **WHEN** a selected consumer has no import path to a separate registering root with a re-export, and another dependency is an inert declaration
- **THEN** the lazy index and enriched members agree with unscreened discovery before and after an overlay introduces an import type and tag map into the declaration and is removed
- **AND** resolution gaps, checker authority, package provenance, overlay reporting and stale reference behavior remain unchanged

### Requirement: Validation of resident library inputs

Discovery SHALL retain complete library semantics on supplied projects. It MAY arrange reads for reuse through supported client APIs. It MUST NOT infer content equality from paths, metadata flags, project identifiers or the prior existence of a cache entry.

#### Scenario: An unchanged standard library survives a refresh

- **WHEN** B opens after A in the same project and both rely on registrations from an unopened module
- **THEN** the engine allows the client to carry unchanged library inputs across acquisition without preloading all libraries on cold admission
- **AND** it validates both programs, preserves unchanged edges and enriched records and checks each template on the current canonical program

#### Scenario: A library or global input changes

- **WHEN** compiler library settings, library replacement contents at the same path or ambient declarations change
- **THEN** current registration, coverage and queried member semantics agree with fresh discovery even if no input is retained
- **AND** insufficient evidence forces ordinary verification or a safe rebuild

#### Scenario: A refresh loses its owner

- **WHEN** cancellation, supersession, disconnect or failure interrupts preparation
- **THEN** the owner drains pending reads, keeps the previous published view intact while leased and cannot commit stale results
- **AND** a reconnected client starts from its own evidence

### Requirement: Mapping owner for binding presentation

Discovery SHALL retain the canonical declaring class of effective reactive configurations separately from the owner of the TypeScript field.

#### Scenario: An in-program compiled decorator follows a class

- **WHEN** a supported decorator call following a subclass configures a Boolean alias on an inherited field
- **THEN** the effective mapping identifies the subclass and the field still identifies the base
- **AND** supplementary JS mappings retain their verified declaration-backed owner

#### Scenario: The subclass and its base have the same class name

- **WHEN** a subclass extends an aliased import with the same original name from another module
- **THEN** its inherited members retain their distinct origin and a merged local interface alone does not establish inheritance

### Requirement: Verified bundled class and decorator identity

The discovery engine SHALL support an exported named class in a verified local assignment sequence and the Lit strategy SHALL recognize an explicitly verified local OXC decorator helper in a supplementary program. All checks MUST preserve existing artifact boundaries and declaration authority.

#### Scenario: An installed base uses bundled Boolean decorators

- **WHEN** a consumer imports a subclass whose base is resolved through a package subpath and the installed modules return the same named class temporary after static initialization
- **AND** a verified local default helper applies an imported Lit property decorator with an unshadowed Boolean constructor to the declared base prototype
- **THEN** the inherited mapping and Boolean conversion are confirmed without a manifest and independently verified negative bindings remain disabled

#### Scenario: An identity check fails

- **WHEN** the sequence returns another class, rewrites the temporary, assigns a static property map between initialization and return, conflicts with the exported outer binding even under an identical inner class name, or the helper import does not identify a supported implementation within the package
- **THEN** no unverified runtime fact becomes authoritative and a bare declaration cannot create an attribute
- **AND** a changed, missing or denied helper is re-evaluated under the same access and invalidation rules as other artifacts

#### Scenario: An earlier barrel re-exports hundreds of names

- **WHEN** more than 512 distinct names from a single module precede a direct component import and the finite file, byte and named traversal budgets are respected
- **THEN** the direct component can still recover confirmed attributes, with the original file and byte limits enforced independently of the number of exported names

#### Scenario: A verified helper applies several decorators

- **WHEN** an installed class uses an array of supported Lit decorators in a verified legacy helper call
- **THEN** the last array entry executes first and the final applied configuration determines the attribute for that field, independently of sibling fields and stale manifest hints
- **AND** an unverified replacement of the exported class or a rewritten prototype constructor invalidates the receiver for direct classes and bundled classes alike

### Requirement: Bounded discovery on observed editor edits

When a continuously observed editor supplies a local document change on the exact preceding lease, discovery SHALL validate that change against its canonical successor. For a proven template-only change it SHALL reuse unchanged resolution edges, registrations and dependency metadata without checking every source, resolving unchanged imports or recollecting unrelated classes. It SHALL preserve isolated checker ownership, UTF-16 evidence and lazy semantics.

#### Scenario: An enriched owner contains the edited method

- **WHEN** a resident application component with reactive metadata and a global tag map receives a static edit in its rendered tag, event or property name
- **THEN** discovery neither requests source metadata per project file nor resolves the project's unchanged imports nor traverses all framework sources and consumer exports again
- **AND** unchanged dependency records retain identity, moved declarations, configuration and documentation have correct current ranges and results match fresh discovery
- **AND** current types come from the new checker and the prior view remains unchanged

#### Scenario: Local evidence is unavailable or superseded

- **WHEN** a change can alter declarations, registration, import targets, another source, package artifacts, roots, options or the current lease, or the host lacks continuous observation
- **THEN** discovery reconciles the uncertain inputs using the canonical program and does not infer a local edit from file paths, versions or the server project identifier
- **AND** normal server refresh, eager and lazy overlays, CLI selection and checker behavior remain independent of editor-only evidence

#### Scenario: Nested static names and simple binding removal

- **WHEN** a recognized nested template receives a static edit or a user removes a simple property read interpolation from a method's returned template with a verified fixed tag result
- **THEN** the successor agrees with fresh discovery and keeps unchanged dependency facts without a new import or registration pass
- **AND** ambiguity, a changed invocation or registration, a changed declaration or an uncertain tag signature cannot authorize that reuse

#### Scenario: Long-running typing does not retain private queries

- **WHEN** a template session checks and completes the same fields through many editor revisions
- **THEN** the work of transferring member references does not grow with past internal operations
- **AND** explicitly returned public references for unchanged members retain their existing lazy successor behavior

#### Scenario: An edit demands a new indexed receiver

- **WHEN** a local name edit requires the first semantic collection of another component after the project has collected framework facts and export aliases
- **THEN** only the requested class needs collection and new type queries use the current checker without rescanning unrelated modules, exports or registrations
- **AND** applicable aliases, inheritance and package provenance agree with fresh discovery even after later edits change the scope or graph

#### Scenario: The importing package owns the route

- **WHEN** a package changes a self-reference in `exports` or an internal name in `imports` and the old and new targets remain members behind another distribution manifest
- **THEN** the observed routing inputs include the importing package and nearer candidates, and a known stale resolution cannot authorize the next generation
- **AND** fresh resolution only vetoes an inconsistent program and never supplies types, declarations or alternate results

#### Scenario: An existing substitution changes in a standalone or nested template

- **WHEN** an observed edit changes a simple literal or property read inside a standalone tag expression or a tag returned directly by a callback, with an unchanged, non-generic, fixed tag result
- **THEN** discovery validates the changed source with its new checker and reuses the unchanged registration, resolution and component facts
- **AND** an edit affecting an enclosing event declaration, a callable expression, export or ambiguous signature receives ordinary reconciliation

### Requirement: Dependency-directed reconciliation of observed sources

For an observed source change within a live server project, discovery SHALL verify the changed inputs on the canonical successor and invalidate evidence according to its dependencies. The cost of validation MUST NOT include source or metadata queries per unchanged program file, verification of every unchanged import or reprocessing all unchanged framework and implementation inputs solely because a document changed.

#### Scenario: An ordinary edit with a global map

- **WHEN** a caller changes a condition, local variable, comment, whitespace, helper, method or expression, including in a component with an unchanged global tag map
- **THEN** the unchanged resolution inputs and dependency facts survive and only changed or affected sources need examination
- **AND** a method with a stable explicit result and no changed public or discovery evidence preserves unrelated semantics and member origins
- **AND** later declarations, inherited evidence and navigation ranges remain current in UTF-16 and earlier snapshots remain unchanged

#### Scenario: A declaration or registration changes

- **WHEN** a source adds, changes or removes a member, alias, documentation, emitted event, decorator or registration, including a registration targeting a class in another file
- **THEN** the current registration order, old and new targets, visibility, source ranges, inheritance, consumer exports and eligible records agree with fresh discovery
- **AND** unchanged dependency JavaScript, unrelated declarations and verified import edges are not reevaluated merely because one contribution changed
- **AND** a newly registered class is discoverable even if it had no former registry entry

#### Scenario: A type changes indirectly

- **WHEN** a method, helper or base changes an inferred type available through imports, a re-export, inheritance or a global declaration
- **THEN** previous semantic references to affected members expire and new queries use the current checker, including for a consumer without an explicit import
- **AND** when influence cannot be isolated, shared semantics are revalidated without treating unchanged routing or installed implementations as changed

#### Scenario: The editor observes unfinished code

- **WHEN** a user leaves incomplete method or class syntax, removes a registration while typing, repairs the source or undoes a multi-location edit
- **THEN** the recovered syntax has the same applicable registrations and issues as fresh discovery on that text
- **AND** a parse error alone cannot justify rechecking every dependency, retaining an obsolete declaration or publishing a superseded result

#### Scenario: Import reachability changes

- **WHEN** an import changes to a different target, becomes unresolved, appears or disappears, including between existing project members
- **THEN** only changed importers and newly required or uncertain resolution inputs need fresh resolution
- **AND** both graphs reflect actual reachability, including newly reachable classes, removed aliases, unresolved import coverage and changes of package provenance
- **AND** registration, recovery and subscription inputs are current even if some former endpoints remain in the canonical program
- **AND** a verified membership change caused by adding or removing the only import path does not require resolving every unrelated importer

#### Scenario: Real uncertainty

- **WHEN** configuration, an ambient resolution input, unexplained membership, package identity, ownership, uncontrolled disk changes or insufficient source evidence invalidate a reuse proof
- **THEN** the engine reconciles every uncertain dependency and may perform broad work when no narrower proof exists
- **AND** it preserves cancellation, transactional publication, stale reference rejection and the standalone overlay and CLI semantics

#### Scenario: Indirect declarations outside the registration graph

- **WHEN** a canonical program contains a source through a reference directive or an ambient type package, and that source can transmit a change to an indexed class or registration
- **THEN** the update accounts for the dependency, including type-only re-exports, UMD names, generic tag-map entries and effective declaration merging order
- **AND** a signature input alone adds no discovery roots, registrations or import coverage
- **AND** the engine does not read all such inputs again on each verified edit

#### Scenario: A reference changes target without changing project membership

- **WHEN** a refresh loses continuous observation and an import in a global declaration resolves to a different file while both possible targets remain in the canonical program
- **THEN** a previously enriched component receiving members through that declaration agrees with a fresh query and its obsolete member origins expire
- **AND** identical source contents or membership cannot by themselves establish that the binding stayed the same
- **AND** subsequent observed edits with stable resolution evidence do not repeat reference discovery

#### Scenario: A package change precedes the server update

- **WHEN** an import through a global reference uses a package export and a change to the routing manifest precedes the server updating its choice
- **AND** the route can be a typed import or a side-effect-only import that loads a global writer without exposing a type in its importer
- **THEN** the routed package inputs are observed even if a nested manifest is closer to the declaration
- **AND** a conflicting native lookup vetoes the stale candidate and a synchronized candidate restores correct results without treating reference-only files as component discovery roots

#### Scenario: A type argument or route changes classification

- **WHEN** a generic superclass consumes a mapped type whose value changes in another file
- **THEN** component classification follows the effective superclass, including disappearance and reappearance of a component
- **AND** if an import edit instead changes an open project source into an external library, incremental adoption enforces the same scope requirements as a fresh acquisition

#### Scenario: A shift leaves some evidence unchanged

- **WHEN** a bare import, whitespace or an edit in a registration file moves declaration ranges
- **THEN** member order and attached documentation agree with the new checker and syntax tree
- **AND** moving a declaration end or changing the encoded width while keeping the same editor offsets preserves fresh checker order for mixed-source classes, including when two imports exchange widths on opposite sides of a class
- **AND** a neutral change to a registration file leaves unchanged external member origins eligible for a new checker lookup

#### Scenario: An installed artifact has multiple editor spellings

- **WHEN** a program supplies an overlay through a linked package directory and recovery reads the same physical artifact through its installed path
- **THEN** the current overlay applies only to a permitted artifact, including when its alias changes target or the overlay is removed
- **AND** conflicting aliases cannot authorize a binding, escapes from the package remain blocked, and an overlay does not add a compiler root
- **AND** two targets inside the same package remain distinct even if the overlay text and its logical name do not change
- **AND** unchanged tracked text under continuous observation requires no repeated path resolution on an unrelated edit, and unrelated JavaScript changes do not recheck every installed artifact

#### Scenario: An unobserved refresh changes the set of open scripts

- **WHEN** a refresh reuses installed metadata and an unrelated script alias closes or opens
- **THEN** final validation and later enrichment check the candidate's actual open documents, including an empty set
- **AND** redirecting a newly opened alias onto an artifact during validation prevents admission and preserves the published snapshot
- **AND** a closed alias cannot veto a current result after it changes target

#### Scenario: A type depends on the tag map without calling a function

- **WHEN** a changed tag mapping affects a type through a standard DOM alias, a generic function instantiation or a specialized type query
- **THEN** members and superclass classification agree with fresh discovery, including after undo
- **AND** references to affected members expire even if an independent call in the same file has a stable primitive signature

#### Scenario: Import edits change where a future source can be found

- **WHEN** a supplied program adds a relative lookup in a different directory without changing project membership
- **THEN** its input evidence accounts for that directory even when the lookup fails or is visible only in an indexed or reference-only file
- **AND** removal of one of two uses preserves the other contribution, removal of the final use releases it and the preceding result remains immutable
- **AND** this observation adds no module resolution or import-coverage entries

#### Scenario: An observed source arrives before the native program catches up

- **WHEN** a disk event can satisfy a missing reference or package import, or can shadow an existing declaration with a higher priority source
- **THEN** a candidate still reporting the superseded input cannot replace the accepted discovery snapshot
- **AND** verification is limited to surviving uses of the affected location with the native resolution mode, including CommonJS directory imports and relative type directives
- **AND** once TS7 observes the new source the retried result agrees with fresh discovery
- **AND** editing a relative lookup alone does not search for an unchanged package again
- **AND** a lower priority type declaration, a different spelling on a case-sensitive server and a path reference ignored under `noResolve` cannot veto a current program

#### Scenario: Another file uses an observed package

- **WHEN** another importer in the same directory uses an observed package or one of its subpaths during continuous editing
- **THEN** it shares the active search for that package root and the importing package scope without repeating their filesystem probes
- **AND** moving a file between the indexed and reference-only sets keeps observations of unrelated surviving importers
- **AND** releasing the final use expires the search, and reintroducing it observes any intervening package installation

### Requirement: Installed base identity through a bundled mixin

For declaration-backed components, discovery SHALL recover confirmed facts on an exported class and its uniquely declared base when an installed implementation applies an imported, base-preserving mixin to that base. A flattened import and a barrel MUST establish the same installed export inside the existing trusted package boundary. Declaration ownership, helper verification, artifact budgets and precedence rules remain in force.

#### Scenario: An installed implementation bypasses a barrel

- **WHEN** a declaration extends a constructor intersection with one `typeof Base` and the installed JS calls a single matching imported mixin with that named base
- **AND** the declaration imports Base from a barrel which the JS also loads and whose corresponding named export resolves to the same module and export used directly by the call
- **THEN** a verified property decorator on a direct anonymous class assigned to the exported Base variable contributes its mapping to the subclass
- **AND** a verified property on the subclass also applies when its named class initializer returns the same temporary after initializing form association, styles and shadow root options
- **AND** an ordinary field or a field decorated only by an unrelated library supplies no implicit attribute

#### Scenario: A route or class cannot be proved

- **WHEN** a barrel or its direct target disagrees, a name is shadowed, multiple bases are possible, a mixin does not preserve its argument, the class or prototype is replaced, or an initializer mutates property metadata outside a supported shape
- **THEN** no unverified owner or binding is admitted from that route
- **AND** independently verified declarations and unrelated owners remain available

#### Scenario: A watched barrel changes

- **WHEN** a confirmed re-export is redirected or restored while the consumer stays open
- **THEN** recovery re-evaluates the affected relationship against current installed artifacts
- **AND** typing in an unrelated consumer template does not reread or reparse those artifacts

#### Scenario: The mixin is re-exported

- **WHEN** the installed call names a mixin exported through a declaration barrel, including a star export
- **THEN** its selected module, resolution mode and package instance must identify one exported value and its single parameter must be the same type parameter preserved by the constructor intersection
- **AND** the additional instance declaration must be identical to the one in the subclass declaration, even if a different package copy has a structurally equal namesake
- **AND** type-only exports, ambiguous stars, incompatible overloads and unresolved or shadowed bindings cannot verify this route

#### Scenario: The subclass registration is available only in JS

- **WHEN** the component decorator alone registers `x-b`, the anonymous class is assigned to Base, and a private alias initializes its styles after declaration
- **THEN** the tag and inherited attribute `appearance` are available without a tag map, consumer registration or manifest and the field retains its declaring Base location
- **AND** assignments through the alias to a prototype constructor or property metadata, including a nested mutation inside a styles initializer, cannot establish this identity

### Requirement: Receiver-specific event evidence

Discovery SHALL retain explicit event type documentation as presentation evidence distinct from the default event shape. It SHALL associate inferred dispatches only with the instance that issues them.

#### Scenario: An instance forwards a notification to another object

- **WHEN** a method calls `other.dispatchEvent`, a nested class emits its own event, or a static method dispatches on the constructor
- **THEN** none of these calls contributes its name, type, documentation or source range to the enclosing component instance
- **AND** supported instance dispatches and explicit class documentation remain available

#### Scenario: An installed anonymous class supplies evidence to multiple strategies

- **WHEN** a verified local class variable has a DOM registration or an observed attribute with a public accessor in addition to Lit property metadata
- **THEN** its verified variable name identifies the same declaring owner for every participating strategy
- **AND** reading an installed property map in a static block cannot hide an otherwise valid binding
- **AND** an unverified mutation in a static initializer or block must not leave the old mapping confirmed

### Requirement: Independent manifest byte accounting

Discovery SHALL apply independent manifest budgets of 32 MiB per file and 128 MiB per recovery context or editor preload lease. Readers SHALL check the open descriptor against the lower of the file limit and remaining budget before allocating or parsing. Existing package boundaries, access checks, freshness and evidence precedence SHALL apply.

#### Scenario: An advertised manifest exceeds the manifest budget

- **WHEN** a single manifest or the next manifest in the read context exceeds the applicable byte limit
- **THEN** the reader withholds its manifest evidence and continues to use independently verified implementation facts
- **AND** reaching the manifest limit does not reduce the supplemental implementation budget

#### Scenario: A valid published manifest exceeds the supplemental limit

- **WHEN** package metadata or configuration identifies a supported local CEM larger than the supplemental byte limits
- **THEN** recovery can use applicable facts from that manifest and the manifest bytes do not reduce the remaining supplemental implementation budget
- **AND** replacing that file invalidates its prior facts even when both manifests exceed the supplemental per-file limit

#### Scenario: The manifest is unavailable or conflicts with implementation

- **WHEN** a large CEM is malformed, denied, outside the resolved package or contradicted by verified JavaScript
- **THEN** it cannot supply the rejected fact and independent verified facts remain available

### Requirement: Local manifest evidence before discovery finishes

Discovery SHALL support obtaining manifest documentation before registration indexing and enrichment. The read SHALL use explicit local package and import inputs from the validated consumer program and SHALL require no template context. Each fact SHALL identify its package instance, manifest revision, module and relevant class declarations. The read MUST NOT confer semantic authority or alter ordinary discovery collection.

#### Scenario: Direct and barrel imports reach the same component

- **WHEN** a local package advertises a supported manifest and the selected subpath names a documented module directly or through explicit same-package manifest exports
- **THEN** both paths identify the same class, its documented tag and its unambiguous inherited names with their own origins
- **AND** an unregistered base supplies documentation without becoming a tag and an unrelated sibling module gains no visibility from the package name alone

#### Scenario: The manifest describes an incomplete graph

- **WHEN** exports, definitions, superclass or inherited references are missing, ambiguous, cyclic, outside the package or exceed traversal limits
- **THEN** the affected path cannot guess which class supplies a fact or import another package through manifest text
- **AND** independent public names and documentation survive, while a field alone implies no attribute, converter, registration or checker type

#### Scenario: An event identifies its declaring ancestor

- **WHEN** a manifest copies an event with an explicit inherited reference
- **THEN** the event keeps that reference only if it resolves to an unambiguous class in the same-package superclass chain
- **AND** an unrelated, missing or ambiguous declaration contributes no inherited event

#### Scenario: Early manifest reads respect package and artifact boundaries

- **WHEN** a requested manifest is missing, denied, malformed, unsupported, remote, a non-file or escapes its package through a path or link
- **THEN** no rejected input supplies documentation or authorizes executing package code
- **AND** independent supported manifests remain eligible, including files above the supplemental byte limits and within the separate manifest budgets

#### Scenario: A workspace package and an installed copy have the same name

- **WHEN** the installed copy lacks a manifest and another workspace directory advertises one at the same package name and version
- **THEN** the installed copy receives no evidence from that directory
- **AND** a permitted workspace link to the actual selected root can use that root's manifest while preserving the original consumer path

### Requirement: Evidence for completed discovery decisions

Discovery SHALL distinguish a settled fact, an explicit negative and a proven exhaustive set from uncertainty and work outside the analyzed scope. Binding evidence SHALL retain the origin of the affected mapping. Discovery SHALL expose an exhaustive public field set only where the declaration and checker establish it. Completing extraction, indexing or a request MUST NOT by itself establish absence or erase independent evidence.

#### Scenario: Lazy registration precedes member analysis

- **WHEN** a registration is indexed before semantic enrichment
- **THEN** discovery identifies only its registration evidence and leaves uncollected member and metadata decisions open
- **AND** an empty indexed member list cannot prove that a documented property is absent

#### Scenario: One final mapping coexists with incomplete coverage

- **WHEN** current installed JavaScript proves a rename for one field and disablement for a second, while another field's implementation is opaque
- **THEN** the first two decisions are final for those fields only, even when overall attribute coverage is incomplete
- **AND** the independently validated manifest alias on the third remains eligible under existing recovery rules without establishing conversion
- **AND** a mapping accepted from the manifest retains that origin even when published by discovery

#### Scenario: Uncertainty changes which evidence can be used

- **WHEN** a nearer unresolved write could override a base alias, competing declaring or configuring classes cannot be distinguished or the required base cannot be resolved
- **THEN** affected decisions remain unresolved and unsafe inherited or conflicting names are withheld
- **AND** independent final decisions survive and uncertainty cannot become either an explicit disablement or an exhaustive member set

#### Scenario: The canonical project resolves a different route

- **WHEN** an import resolves through a different export condition, package instance, project reference or re-export than a provisional route
- **THEN** the actual consumer resolution and the declaring import's own mode determine which class declarations and base-class import paths apply
- **AND** matching tag, class name, version, file stem or declaration map alone cannot transfer documentation to the resolved class declaration
- **AND** membership, observed importers, index coverage, implementation verification and checker work retain their ordinary scope

### Requirement: Explicit indexing on a supplied program

Embedded discovery SHALL allow a lazy supplied program to request registration indexing explicitly without any collection roots. The index SHALL retain the existing registration and on-demand enrichment semantics. Ordinary empty collection requests MUST stay uninitialized.

#### Scenario: An existing program supplies only its registration index

- **WHEN** a host explicitly requests indexing with an empty collection scope on an existing configured program
- **THEN** registrations are discoverable before member collection and only requested receivers are enriched
- **AND** an index-only request cannot also include source roots or overlays

### Requirement: Generic class evidence

Discovery SHALL identify collected TypeScript classes that declare type parameters with optional framework-neutral evidence on the component record. The evidence MUST come from the authoritative class declaration and MUST NOT specialize the declaration, its CEM or its opaque member references for a tag.

#### Scenario: Generic declaration and concrete subclass

- **WHEN** eager collection or lazy enrichment resolves a source or declaration-backed generic class and a non-generic subclass with a fixed base argument
- **THEN** only the generic class carries the type parameter marker, including when every parameter has a default
- **AND** reading or writing a member by declaration, member and role preserves reference identity regardless of which tags were analyzed

#### Scenario: Generic evidence after a class edit

- **WHEN** a class gains or loses its type parameters in a later snapshot
- **THEN** its collected evidence agrees with fresh discovery and no checker object or instantiated type escapes in the record

### Requirement: Registered local class ownership

Eager discovery SHALL retain named, module-level TypeScript component classes with verified registration evidence in the selected graph even when they have no export. Both modes MUST limit tag-map registrations to the checker's global map and preserve publication, deduplication, registration scope and current declaration identity. Local registration alone MUST NOT confer consumer export provenance or cause collection of unrelated classes.

#### Scenario: An unexported owner competes with a tag map

- **WHEN** a module registers a local generic class and the global tag map names a different owner, or a local concrete class competes with an exported generic owner for the same tag
- **THEN** both eager and lazy views retain the actual registration evidence and do not silently substitute the competing owner
- **AND** a local concrete subclass with a fixed base argument remains eligible without a tag map

#### Scenario: A module declares a lookalike tag map

- **WHEN** a module registers a list and augments the global `HTMLElementTagNameMap` for it, but a module-local interface of the same name maps the tag to another class
- **THEN** only the global map contributes a registration and the other class stays absent unless it has independent registration evidence
- **AND** adding and removing a genuine second definition introduces and clears the conflict in agreement with fresh discovery

#### Scenario: Candidate filtering and changed registrations

- **WHEN** a registered local class is collected with and without candidate filtering, then a later snapshot exports it, removes the export or removes the registration
- **THEN** discovery matches fresh collection without duplicate records, spurious export provenance or stale membership
- **AND** ignored declarations, unregistered helpers and files outside the selected graph do not enter the result

### Requirement: Public setter parameters on generic classes

Discovery SHALL use the checker type of a public setter parameter independent of the receiver. It MUST NOT use the getter as write evidence or specialize a setter by hand.

#### Scenario: Asymmetric setter on a generic class

- **WHEN** a generic class in source or a declaration file has a getter returning `number` and a public setter taking `string | number`
- **THEN** eager and lazy reads retain `number` and writes use `string | number` even without a tag map
- **AND** a private or protected setter does not grant write access even if a public getter is present

#### Scenario: Unavailable setter substitution

- **WHEN** the checker returns a setter parameter containing an open class parameter or receiver-dependent `this` type, including `T | null`, `T[]` or `this["payload"]`
- **THEN** the setter write is unavailable even when the tag map specializes the class
- **AND** an independently established inherited setter keeps its own write type
