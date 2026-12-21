## ADDED Requirements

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
