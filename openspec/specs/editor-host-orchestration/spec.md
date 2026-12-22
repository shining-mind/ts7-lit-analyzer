# editor-host-orchestration Specification

## Purpose

Coordinates VS Code documents, projects, and registry sessions so interactive analysis uses current unsaved content according to the selected trigger policy without publishing stale results, mixing project state, or retaining unbounded native sessions.

## Requirements

### Requirement: Open-document state tracking

The editor host SHALL track supported workspace documents by URI and document version only while at least one visible editor tab contains each document. Background text models without a visible tab SHALL NOT enter analysis state. Dirty document text SHALL become analysis overlay input when the selected trigger policy runs analysis; saving or closing SHALL remove that overlay while retaining already collected scope data.

#### Scenario: Dirty document opened

- **WHEN** a supported document is opened with unsaved text
- **THEN** its project scope is scheduled for initial analysis and its URI, version, and text are available as overlay input

#### Scenario: Document changed

- **WHEN** a tracked document changes
- **THEN** the latest version and text replace its previous desired overlay input without losing the document state even if analysis is deferred

#### Scenario: Document saved or closed

- **WHEN** a tracked document is saved or closed
- **THEN** its unsaved overlay is removed and no later scheduled update reintroduces the old version

#### Scenario: Background text model without a visible tab

- **WHEN** a supported text model is loaded or already known without a visible editor tab
- **THEN** it is excluded from tracked documents and does not schedule analysis

#### Scenario: Retained model is reopened

- **WHEN** the last tab was closed but VS Code retained the text model and a tab for that document opens again
- **THEN** tracking resumes with the current model text and version without depending on another model-open event

#### Scenario: One of several visible tabs closes

- **WHEN** a document is shown in split or multiple visible tabs and only some of them close
- **THEN** tracking continues until the last visible tab closes

#### Scenario: Tracker initializes with background models

- **WHEN** the tracker initializes while supported text models are known but only some have visible tabs
- **THEN** it loads and tracks only the visible documents

### Requirement: Per-document project association

The production editor host SHALL obtain each tracked document's default project from the active native-preview session. It SHALL isolate resident lazy registry sessions by workspace, connection and canonical project identity. It MUST NOT select projects by path proximity or spawn a second server for routing. The default-project probe remains independent evidence.

#### Scenario: Several project configurations

- **WHEN** documents belonging to different tsconfig projects are open
- **THEN** each document uses its associated project and resident sessions retain distinct project identities

#### Scenario: Multi-root workspace

- **WHEN** workspace folders contain projects with the same relative configuration path
- **THEN** their documents and sessions remain isolated by workspace folder and canonical project identity

#### Scenario: Document without a configured project

- **WHEN** the server associates a document with an inferred project
- **THEN** the host uses that project's identity without fabricating a config path

#### Scenario: Multiple containing projects and reassociation

- **WHEN** a file belongs to several projects and the server chooses or changes its default project
- **THEN** the selected project supplies analysis even when a different config is closer
- **AND** an obsolete association cannot publish findings or answer a request

#### Scenario: No usable project

- **WHEN** the current server snapshot cannot identify a program for the document
- **THEN** the host reports unavailable analysis and withholds results until association succeeds

### Requirement: TypeScript default-project association evidence

The change SHALL retain an executable probe demonstrating TS7 default-project association for configured, inferred, and multiply included files without creating a production association session or selecting a synthetic analysis program.

#### Scenario: Multiple containing projects

- **WHEN** the association probe evaluates a document included in multiple configured projects
- **THEN** TS7 returns its configured default project rather than the probe choosing by configuration-path proximity

#### Scenario: Document without a configured project in the probe

- **WHEN** the association probe evaluates a document outside the configured projects
- **THEN** TS7 returns an inferred-project identity

### Requirement: Configurable analysis triggers

The editor host SHALL provide `onType` and `onSave` analysis modes, defaulting to `onType`, plus configurable debounce and maximum-wait intervals for type-driven analysis. Both modes SHALL perform initial analysis on open and immediate save/close reconciliation.

#### Scenario: Type-driven analysis

- **WHEN** `onType` is selected and a tracked document changes
- **THEN** its latest state becomes eligible for analysis after the configured debounce using the coalesced serialized scheduler

#### Scenario: Continuous typing reaches maximum wait

- **WHEN** changes keep arriving before the trailing debounce expires for the configured maximum-wait interval
- **THEN** the oldest pending change makes the latest coalesced state due for analysis no later than that interval instead of restarting the wait indefinitely

#### Scenario: Maximum wait expires during an earlier run

- **WHEN** maximum wait expires while an earlier mutation of the same session has not settled
- **THEN** one due run retains the latest coalesced state and starts after the earlier run settles without concurrent mutations of that session or a promise of fixed completion latency

#### Scenario: Save-driven changes are deferred

- **WHEN** `onSave` is selected and a tracked document changes without being saved
- **THEN** the host updates only desired document state, marks the accepted view stale, and does not schedule analysis or mutate session overlays for that change

#### Scenario: Save-driven analysis

- **WHEN** a document is saved in either mode
- **THEN** its saved state is reconciled immediately, its unsaved overlay is removed, and any obsolete type-driven work is superseded

#### Scenario: Close in either mode

- **WHEN** a tracked document is closed in either mode
- **THEN** its overlay is removed immediately and subsequent publication for the closed document is rejected

### Requirement: Cross-project unsaved updates

On an analysis trigger the editor host SHALL reconcile the complete current set of tracked documents against the shared server state for every resident project. Recreated sessions SHALL use the latest state. The host MUST NOT replay document notifications or overwrite native-preview buffers. Publication SHALL require evidence that the program reflects contributing documents.

#### Scenario: Referenced project document changes

- **WHEN** an unsaved edit in another open document changes the referenced component's `count` type from `number` to `string` under `onType`
- **THEN** the unchanged consumer loses the string assignment error, its numeric assignment becomes invalid and hover shows `string`
- **AND** reverting the edit restores the original diagnostics and type without a save or a mixed-snapshot query

#### Scenario: Evicted consumer catches up

- **WHEN** a project was evicted while relevant overlays changed and is subsequently reactivated
- **THEN** its replacement session reconciles the complete current overlay set before publishing a current view

#### Scenario: The editor is ahead of the pipe

- **WHEN** the server still supplies older text for the consumer or its edited component
- **THEN** the host withholds results, retries synchronization within a bound and reports persistent mismatch as unavailable
- **AND** it publishes only for the latest matching inputs, even if an earlier read finishes later

#### Scenario: Save-driven scheduling with a live server

- **WHEN** an unsaved edit under `onSave` reaches the server before the next host trigger
- **THEN** the host invalidates obsolete results without scheduling analysis for the edit or serving stale features
- **AND** save or close immediately reconciles the latest state, including dependent consumers

### Requirement: Minimum active TypeScript version

The extension SHALL verify the active server SDK before opening an analysis connection and after every initialization. The minimum supported TypeScript version SHALL be `7.1.0-beta` using semantic version precedence including prereleases. A sufficient version MUST also provide a compatible API and server connection. The extension MUST NOT change user settings or silently use a spawned fallback.

#### Scenario: Active SDK is too old

- **WHEN** native-preview selects `7.0.2` or `7.1.0-alpha` even though a newer package is installed in the workspace
- **THEN** the extension starts no analysis connection, clears obsolete results and explains the detected version, minimum version and how to select a compatible SDK

#### Scenario: Minimum and later releases

- **WHEN** the selected SDK reports `7.1.0-beta`, `7.1.0` or a newer release
- **THEN** it passes the minimum check without an exact-version restriction
- **AND** the extension verifies a default project for an open TypeScript or JavaScript file before reporting template analysis readiness
- **AND** a missing, failed or superseded lookup releases the candidate without making template analysis available

#### Scenario: Missing or incompatible provider

- **WHEN** native-preview cannot initialize, the SDK version is missing or malformed, or the selected client and server cannot communicate
- **THEN** analysis remains unavailable with an actionable dependency or compatibility diagnostic and no stale findings
- **AND** a later compatible initialization enables recovery without editing the user's settings

#### Scenario: Standalone stylesheet project demand

- **WHEN** no TypeScript editor is available and an eligible stylesheet selects a configured project
- **THEN** the connection verifies the SDK and the canonical configured project before publishing stylesheet analysis
- **AND** it makes no template analysis ready until a native default project has been verified for a TypeScript or JavaScript editor

### Requirement: Recoverable native-preview connection

The host SHALL invalidate connection-scoped state on loss or reinitialization, reject late work and obtain a fresh connection through native-preview. It SHALL preserve the existing trigger, cancellation, residency and logging policies. Cleanup SHALL release only owned resources.

#### Scenario: Server restarts during a request

- **WHEN** a server restarts while diagnostics or a feature request is pending, even with the same SDK and document versions
- **THEN** old results and failures are discarded, projects are reassociated and tracked documents are reconciled on the new connection
- **AND** diagnostics and property features recover without reopening the files or duplicating registrations

#### Scenario: Connection race or shutdown

- **WHEN** an older initialization finishes after a newer one or after deactivation
- **THEN** it releases its resources without becoming active, resurrecting timers or publishing results
- **AND** shutdown awaits owned cleanup without terminating the shared language server

### Requirement: Coalesced serialized scheduling

In `onType` mode, the editor host SHALL debounce and coalesce document changes per project while bounding postponement with maximum wait. In both modes it SHALL serialize mutations and feature enrichment for each registry and immediately reconcile save/close. Session creation or completion for a superseded workspace state SHALL NOT become current.

#### Scenario: Rapid consecutive changes

- **WHEN** several document versions arrive while type-driven work is pending or in flight
- **THEN** earlier work is logically cancelled or superseded and a following run applies only the latest coalesced state

#### Scenario: Save during debounce

- **WHEN** a document is saved while its project has pending scheduled work
- **THEN** pending timers are flushed or replaced so the saved state is applied without reintroducing its unsaved overlay

#### Scenario: Superseded session creation

- **WHEN** asynchronous session creation finishes after its project state has been superseded or disposed
- **THEN** the host disposes that session rather than publishing it as current

### Requirement: Edits after analysis becomes due

Once pending `onType` work becomes due, the host SHALL preserve one eligible run for that project until execution starts or a lifecycle or trigger change supersedes it. Further edits SHALL update its inputs without imposing another timer delay. Session mutations SHALL remain serialized within each registry.

#### Scenario: An edit arrives after maximum wait expires

- **WHEN** an earlier operation holds the queue through the maximum wait and one or more edits arrive after expiry but before release
- **THEN** the next eligible turn starts exactly one successor using the latest inputs without waiting for another debounce or maximum wait
- **AND** releasing the queue without the extra edits gives the same single start with the corresponding latest inputs

#### Scenario: The project changes during admission

- **WHEN** a newer edit supersedes an asynchronous project lookup for a due run before analysis starts and the document remains in the same resident project
- **THEN** the host admits the latest inputs without another timer delay and discards obsolete lookup results

#### Scenario: Save or close supersedes queued typing

- **WHEN** a tracked document is saved or closed while a type-driven run is waiting or already due
- **THEN** immediate reconciliation uses the current saved or remaining document state and superseded typing causes no second analysis
- **AND** a closed document receives no publication

#### Scenario: Switching to save-driven analysis with an unsaved edit

- **WHEN** the user switches to `onSave` while an unsaved edit is waiting or already due
- **THEN** releasing the queue or expiring an old timer cannot analyze that edit or expose stale results
- **AND** the next eligible open, save or close reconciles the latest state

#### Scenario: Project ownership ends

- **WHEN** the project is evicted or disposed while analysis is due
- **THEN** its old work cannot recreate a session, publish results or consume a later project's pending edits

### Requirement: Live analysis interval changes

Changes limited to `analysis.debounceMs` or `analysis.maxWaitMs` SHALL preserve accepted results, in-flight work and existing timer deadlines. Each newly armed timer SHALL use the latest configured value for its interval.

#### Scenario: Intervals change with no pending edits

- **WHEN** either or both intervals change with current results in two resident projects
- **THEN** both projects retain their diagnostics and provider availability without reopening projects or scheduling analysis

#### Scenario: Intervals change during a burst of edits

- **WHEN** the intervals change before either timer expires
- **THEN** without another edit the original deadlines still apply
- **AND** another edit before expiry uses the new debounce while preserving the original maximum-wait deadline
- **AND** a fresh burst after the run starts uses both new intervals

#### Scenario: Intervals change after expiry or during analysis

- **WHEN** only the intervals change while a run is due or executing
- **THEN** the host neither postpones nor duplicates a due run and allows an otherwise current execution to publish

### Requirement: Provider requests during pending analysis

A current, eligible hover, completion or definition request under `onType` SHALL bring its project's pending analysis forward once before reading the result. Provider cancellation MUST NOT delay or duplicate shared analysis. Providers MUST NOT bypass deferred `onSave` work or return stale results. Eligible name completions SHALL use independently validated current markup during analysis of a proven local edit.

#### Scenario: Several requests share a pending edit

- **WHEN** eligible requests for the same current revision arrive during debounce or while the run is already due
- **THEN** one analysis becomes or remains due and each live request uses an accepted result or the independently validated name completion for that revision

#### Scenario: A request arrives cancelled or stale

- **WHEN** a request is already cancelled or targets an outdated version on arrival
- **THEN** it returns no result and leaves pending deadlines unchanged

#### Scenario: A request is cancelled after bringing analysis forward

- **WHEN** a live request brings analysis forward and is subsequently cancelled
- **THEN** it returns no result and the shared run remains due or continues for the current inputs

#### Scenario: Providers respect deferred edits

- **WHEN** an unsaved change is deferred under `onSave` and a provider is requested
- **THEN** the request returns no stale result and triggers no analysis, even if a previous type-driven run had become due

#### Scenario: An available name does not wait for rules

- **WHEN** a tag, property, attribute, toggle or event request joins a proven local edit during preparation or during the rule pass, the receiver needs no additional enrichment and the rule pass is delayed
- **THEN** the request returns before the delayed rules finish with the same items, replacement spans and ordering as a normal query after validating the current canonical markup, generation, owner, requesting document and all contributing inputs
- **AND** the response does not publish an analysis, advance coverage, authorize subsequent requests or release a deferred change
- **AND** value completion, hover, navigation, new enrichment and unverified inputs still require the normal publication barrier

#### Scenario: More typing overtakes delivery or diagnostics

- **WHEN** a request loses its owner, version, generation or any contributing input before delivery, or the caller cancels
- **THEN** no obsolete answer is returned and cancellation of one request leaves other live callers and shared analysis intact
- **AND** a later verified edit of the same document can reuse the last canonical input while a superseded rule pass cannot publish diagnostics or coverage

#### Scenario: Failure follows an independently validated name

- **WHEN** a valid name has been returned and the diagnostic batch subsequently fails, is cancelled, or can only be displayed partially
- **THEN** the response confers no accepted revision, reusable provider authorization or coverage transition
- **AND** a later valid publication compares with the last fully accepted coverage

#### Scenario: Another local change supersedes a canonical successor

- **WHEN** A and B have an accepted publication, A receives a verified new lease and a name, and two more edits to A arrive while its rules are running
- **THEN** the last edit can be verified against that lease without a dependency sweep or separate analysis of the intermediate text
- **AND** B retains its Problems and the next fully accepted result compares against the last fully accepted history
- **AND** an intervening contributing change to B or on disk requires normal reconciliation

#### Scenario: A deletion crosses an interpolation

- **WHEN** continuous deletion temporarily breaks TypeScript syntax inside the template and then removes the whole binding
- **THEN** a due run can inspect the malformed canonical file without accepting it as a local successor, and the next change can cancel unnecessary broad work
- **AND** the final well-formed file can use the preceding verified lease if all intervening events were local and the new proof succeeds
- **AND** if typing stops on an uncertain input, ordinary reconciliation runs without requiring a save or another edit

#### Scenario: A new receiver expands a local batch

- **WHEN** one local edit first requires enrichment while a second consumer is open on the same project
- **THEN** the editor prepares any additional consumers before starting rules and runs each selected file exactly once on the final generation
- **AND** a subsequent edit with no new demand admits only the edited consumer for template processing while still validating all contributors
- **AND** the optional expansion can never bypass the fixed server scope, and failure to attach or detach a name request drains started checker reads before the lease ends

#### Scenario: Another consumer has Problems during a substitution edit

- **WHEN** a substitution edit in A is uncertain during debounce and then the canonical successor proves the edit local while B remains unchanged
- **THEN** the host can restore B's withdrawn Problems from neutral diagnostic data in the same validated publication as A without running B's template rules
- **AND** it validates B's URI, version, lifetime and contribution before publication and never reuses a prior template result, checker reference or provider authorization
- **AND** a dependency on changed evidence, a new enrichment or an uncertain change requires checking the affected consumers

### Requirement: Bounded resident project sessions

The editor host SHALL enforce a configurable positive limit on live and asynchronously creating registry sessions. When the limit is reached, a newly active project SHALL obtain a slot through automatic LRU eviction of a non-active runtime rather than being denied analysis. The active editor's project SHALL have eviction priority protection, and document/project associations SHALL NOT count against the session limit.

#### Scenario: New project at the residency limit

- **WHEN** a document from another project becomes active while the resident-session limit is full
- **THEN** the least-recently-used eligible runtime is cancelled and disposed, after which the new project is created and analyzed without requiring the user to close another project

#### Scenario: Evicted runtime had in-flight work

- **WHEN** eviction selects a runtime with pending or in-flight work
- **THEN** that work is logically cancelled, settlement and disposal precede slot reuse, and no result from the evicted runtime is published

#### Scenario: Evicted dirty document is reactivated

- **WHEN** a document whose runtime was evicted becomes active or receives a new analysis trigger
- **THEN** the host recreates the session from the tracked URI, latest version, current text, and complete overlay state without losing unsaved edits

#### Scenario: Background broadcast would exceed the limit

- **WHEN** dirty overlays change while some associated projects are evicted
- **THEN** the broadcast updates resident sessions only and does not recreate evicted sessions merely to perform background work

### Requirement: Generation and document-version staleness

The editor host SHALL accept a result only when its project run, registry generation, contributing document versions, and residency ownership are current. Cancellation, eviction, or failure from superseded work SHALL NOT replace current state or surface as a current failure.

#### Scenario: Older operation finishes last

- **WHEN** an older analysis operation completes after a newer document version has been scheduled
- **THEN** its result is discarded and the latest accepted view corresponds to the newest complete input state

#### Scenario: Current operation fails

- **WHEN** the newest non-cancelled analysis operation fails
- **THEN** the host reports that failure with project identity while retaining the last known good view explicitly as stale

### Requirement: Leveled diagnostic output and opt-in measurements

The editor host SHALL write diagnostics to a VS Code Output channel using `normal`, `verbose`, and `debug` levels. Normal mode SHALL log only important lifecycle events, warnings, and errors and SHALL NOT enable TS7 timing, request timing snapshots, sample process memory, or run instrumentation timers solely for diagnostics. Verbose and debug modes MAY enable those measurements, with debug providing the most detailed correlated event metadata.

#### Scenario: Normal mode has no instrumentation overhead

- **WHEN** documents are analyzed with normal logging
- **THEN** no diagnostic memory sampler, instrumentation timer, TS7 timing collection, or timing-retrieval request is active

#### Scenario: Verbose operational diagnostics

- **WHEN** verbose logging is enabled and an analysis run completes
- **THEN** the Output channel records correlated routing, scheduling, lifecycle, duration, timing, and resource summaries without source text

#### Scenario: Module-resolution fallback diagnostics

- **WHEN** verbose or debug logging accepts an instrumented analysis result
- **THEN** its accepted-run summary includes the current result's module-resolution fallback count without module specifiers or source text

#### Scenario: Debug stale-result diagnostics

- **WHEN** debug logging is enabled and work is cancelled, evicted, or rejected as stale
- **THEN** the Output channel records the relevant project/session identity, document versions, run/generation identity, reason, and available timing/resource deltas without source text or AST dumps

#### Scenario: Instrumentation is disabled again

- **WHEN** the user returns from verbose or debug to normal logging
- **THEN** diagnostic samplers and timers stop and subsequent sessions run with TS7 timing disabled without requiring a VS Code restart

### Requirement: Coverage changes in Output

The host SHALL summarize accepted discovery and template coverage separately by project and issue code. At normal level it SHALL report counts for the first incomplete result, changes to nonempty groups and verified recovery. Recovery requires zero issues and continued observation of every owner of that group's preceding gaps. The host SHALL preserve the full issue lists and publication of Problems independently of log suppression.

#### Scenario: Repeated edits leave coverage unchanged

- **WHEN** a project first reports two unresolved imports and one template issue, then accepts the same issues in a different order after unrelated edits
- **THEN** normal Output identifies the project, issue sources, codes and counts once, without per-issue details
- **AND** changing revisions, generations or result ordering alone produces no further coverage entries
- **AND** ordinary diagnostics still update on each accepted publication

#### Scenario: The missing import changes

- **WHEN** an import changes from `./first.js` to `./other.js` in the same file with the same issue count
- **THEN** normal Output reports the change once without printing either module specifier
- **AND** a later change of affected file or issue code is also visible at equal counts

#### Scenario: Only the issue range changes

- **WHEN** two accepted publications differ only in the start or end of one issue's range, with the same project, source, code, file, module specifier and count
- **THEN** normal Output reports exactly one change for the affected group
- **AND** reordering the issues or editing outside the range while preserving all issue coordinates and other evidence produces no further coverage entry

#### Scenario: Partial and full recovery

- **WHEN** a previously incomplete project resolves all missing imports while a template issue remains and then repairs the template
- **THEN** Output identifies each recovered group once and reports no further recovery on clean runs
- **AND** a project that starts clean emits no recovery entry

#### Scenario: Closing the only affected consumer

- **WHEN** only B has a missing import and a template gap, A stays open and closing B removes it from both checks
- **THEN** Problems clears B independently and the next fully accepted publication silently removes both groups from current history
- **AND** repeated results stay quiet and reopening unchanged B reports each current count once without a recovery entry

#### Scenario: Discovery still reaches a closed file

- **WHEN** A still imports B after its last tab closes, B's missing import persists and its template is no longer checked
- **THEN** discovery retains the unchanged gap and template history drops the departed gap without either group emitting a summary
- **AND** reopening B restores the template count without duplicating discovery output
- **AND** resolving the import under observation reports `count: 0, recovered: true` once for discovery and subsequently repairing the observed template does the same once for analysis

#### Scenario: Two consumers share a code

- **WHEN** A and B each contribute one issue to the same group and only B leaves that check
- **THEN** Output reports the change from two to one once with no recovery, preserving A's remaining gap
- **AND** reopening unchanged B restores two once without recovery
- **AND** the same behavior applies independently to discovery and template groups

#### Scenario: Scope and repairs change together

- **WHEN** one accepted publication repairs A's gap and drops B from observation for the same previously nonempty group
- **THEN** the group disappears silently
- **AND** if instead only an unaffected C leaves observation while A and B are checked and clear, the zero count reports recovery once

#### Scenario: A dependency disappears while tabs stay open

- **WHEN** an edit removes the last import path from A to C and C had the only unresolved import
- **THEN** discovery drops the group silently even if C remains in the TypeScript program
- **AND** subsequent publications with no observed issues do not announce a delayed repair

### Requirement: Coverage history belongs to accepted project results

The host SHALL update coverage history only after accepting the entire project publication, including every document version in that publication. Scheduled and interactive publications SHALL compare against the last fully accepted coverage for the same resident project and server connection. Ordinary session replacement SHALL preserve this history. Eviction, project disposal and server replacement SHALL clear it.

#### Scenario: One document fails the version check

- **WHEN** a project has accepted coverage gaps and the next publication passes the version check for one document but fails it for another
- **THEN** the host emits no coverage change or recovery and preserves both discovery and template history for the entire project
- **AND** the next fully accepted publication compares with the last fully accepted one, even for the document that passed the check

#### Scenario: A rejected publication has different or empty coverage

- **WHEN** the last fully accepted publication reports a missing import and a template gap and the host rejects a publication with a different set of issues or no issues at all
- **THEN** neither rejected result changes history or emits a coverage entry
- **AND** accepting the original gaps again stays quiet and the first fully accepted clean publication covering those same owners reports each recovery once

#### Scenario: Rejected results cannot hide a change

- **WHEN** a cancelled, stale or failed run or a rejected document publication intervenes between two accepted results with identical gaps
- **THEN** the intervening work produces no coverage transition and the second accepted result stays quiet
- **AND** an accepted refresh after interactive enrichment reports any real transition against that same history

#### Scenario: Independent projects and server restart

- **WHEN** two projects report identical gaps and only one recovers
- **THEN** both initial summaries appear and only the repaired project reports recovery
- **AND** after eviction and recreation or server restart the next incomplete result for each recreated project appears as a first occurrence

#### Scenario: A smaller publication is never fully accepted

- **WHEN** a cancelled, rejected, superseded or partially displayed publication would have removed an affected consumer from either check
- **THEN** neither the counts nor the observed owners in either history change and no coverage transition appears
- **AND** a fully accepted interactive or scheduled publication with the original issues stays quiet
- **AND** a subsequent fully accepted reduction updates that same history even when it produces no summary

### Requirement: Coverage details by logging level

Verbose and debug Output SHALL identify affected files, supplied ranges and available unresolved module specifiers in separate coverage details. Coverage reporting SHALL preserve resource and timing events, debug scheduling, cancellation and staleness information, and normal-mode instrumentation inactivity. It MUST NOT expose source bodies or ASTs.

#### Scenario: A user enables details without restarting

- **WHEN** the user switches from normal to verbose while an unresolved import and a template gap persist
- **THEN** the next accepted analysis shows their current details even if counts are unchanged
- **AND** absent ranges remain absent and the accepted-run performance summary contains no module specifiers

#### Scenario: Debug and return to normal

- **WHEN** the user enables debug, supersedes an analysis and switches back to normal
- **THEN** debug preserves detailed scheduling and rejection information and only accepted coverage is reported
- **AND** normal logging resumes without per-issue details, instrumentation or a duplicate summary for unchanged coverage

### Requirement: Honest registry memory diagnostics

Verbose/debug resource diagnostics SHALL distinguish per-runtime logical footprints from shared process memory. They SHALL NOT claim exact per-registry JavaScript consumption or native RSS without a supported process identity. Isolated probe measurements SHALL retain their attribution limitations.

#### Scenario: Registry resource summary

- **WHEN** a verbose/debug memory sample is taken after a lifecycle event or analysis run
- **THEN** it reports the runtime's logical footprint and the shared Extension Host memory sample with explicit scope and does not force garbage collection or create a heap profile

#### Scenario: Native memory cannot be attributed

- **WHEN** the active spawned TS7 API does not expose a supported process identity for a session
- **THEN** production diagnostics omit per-session native RSS rather than guessing from process-name matches

### Requirement: Editor lifecycle cleanup

Editor deactivation, project removal, and runtime eviction SHALL cancel pending work, clear timers and diagnostic samplers, dispose owned sessions, and prevent subsequent result publication. `deactivate()` SHALL await owned cleanup.

#### Scenario: Extension deactivation

- **WHEN** the extension deactivates with scheduled and in-flight work
- **THEN** all owned work is logically cancelled and all sessions are disposed without later publication

### Requirement: Real editor-host verification

Open/change/save/close behavior, visible-only initialization, background-model exclusion, retained-model reopen, split-tab lifecycle, both trigger modes, type-driven maximum wait, project routing, cross-project updates, LRU eviction/recovery, staleness, logging levels, and normal-mode instrumentation inactivity SHALL be exercised in a real Extension Development Host; deterministic scheduler tests alone SHALL NOT establish VS Code integration.

#### Scenario: Extension Host orchestration

- **WHEN** the orchestration fixture is exercised in the Extension Development Host
- **THEN** observed project/session state and document versions demonstrate the required routing, update, eviction, logging, and staleness behavior without claiming template diagnostics

### Requirement: Batch analysis of current editor consumers

For scheduled analysis or interactive refresh, the server-backed editor SHALL batch affected open consumers in order. New scopes, uncertain changes or changed shared semantics require all eligible consumers in the resident. It SHALL reconcile all tracked and external inputs regardless of selection and show diagnostics only from a fully validated final generation. A local output failure SHALL NOT discard other verified diagnostics or count as a fully accepted publication.

#### Scenario: Four consumers share one resident

- **WHEN** a single reconciliation admits four open consumers that need different lazily indexed tags, plus a contributing dependency without a tab
- **THEN** the host requests one batch, each consumer receives one actual rule pass on the same final generation and the dependency receives no template results
- **AND** one fully accepted publication covers the consumers, including files with empty diagnostics, regardless of synchronization attempts

#### Scenario: An interactive query enriches a new tag

- **WHEN** a request on A adopts its own enriched view while B is open in the same project
- **THEN** one batch refreshes both consumers if their accepted generation is outdated, and the host validates both files before publishing or serving current features
- **AND** after that refresh alternating current queries on A and B trigger no additional analysis, diagnostic clears or publications until relevant evidence changes

#### Scenario: Cancellation after enrichment

- **WHEN** a provider is cancelled after enrichment commits but before the matching refresh completes
- **THEN** no cancelled answer is delivered and the old generation cannot serve as current
- **AND** the host reconciles the current resident through shared work without losing other live callers or resurrecting a superseded owner

#### Scenario: Rejection at the final boundary

- **WHEN** an input version or lifetime changes, a project loses ownership or the shared snapshot or generation is uncertain
- **THEN** no diagnostics, coverage transition or provider answer from the invalid run become current
- **AND** if the live model diverged from tracking, the host reconciles the changed input under the configured trigger without retrying unchanged work

#### Scenario: A virtual model shares a consumer path

- **WHEN** a tracked file and an untracked historical model have the same file name, even with equal versions
- **THEN** only the captured URI and its live version determine the publication target regardless of model order
- **AND** the virtual model cannot substitute for a missing file

#### Scenario: Only the output for one consumer fails

- **WHEN** A and B have validated current inputs in the same final generation and an individual diagnostic in B cannot be rendered
- **THEN** VS Code displays verified diagnostics for A and any valid diagnostics for B, removes obsolete findings and reports the incomplete display
- **AND** this display cannot advance the accepted revision, authorize a new provider answer or change coverage history
- **AND** a later valid batch compares coverage with the last fully accepted publication and late cleanup cannot clear it

#### Scenario: An edit is confined to the active template

- **WHEN** after a fully accepted publication a user types or erases characters within one open consumer's static template and the canonical change is proven local
- **THEN** only that consumer needs a rule pass and unrelated consumers keep current Problems and coverage without an extra check or diagnostic clear
- **AND** the host validates ownership, observed inputs, all contributing documents and the final generation before acceptance and provider return
- **AND** any independently demanded lazy enrichment follows existing generation and publication rules

#### Scenario: The editor observes another input

- **WHEN** another contributing document changes or the host observes a disk, configuration, resolution or supplemental change before the local update commits
- **THEN** the event invalidates the local proof and the next eligible reconciliation includes all potentially affected consumers
- **AND** cancelled or superseded work cannot clear a newer display, release deferred edits, advance accepted coverage or suppress the additional change

#### Scenario: A package redirect preserves membership

- **WHEN** a declaration or file behind a package export changes target between two existing program members, including outside a workspace or in an excluded directory
- **THEN** the host covers the resolution inputs independently of recursive workspace exclusions or rejects local reuse when observation is uncertain
- **AND** a local edit cannot make a late structural notification disappear
- **AND** if the server still uses the former target, the affected publication waits for synchronization or fails without advancing accepted history

#### Scenario: A physical path or a tentative contributor changes

- **WHEN** a contributor is written through a linked file or directory or the first acquisition observes a package change before publication
- **THEN** the affected resident revokes the candidate, including events on physical aliases and on the link itself
- **AND** duplicate notifications for a tracked save do not release deferred work, and unrelated directory entries do not become expected sources

#### Scenario: An observed regular file becomes a link to an open file

- **WHEN** a source or a metadata artifact changes from a regular file to a link to an already tracked document
- **THEN** the different target invalidates the previous evidence even if the notification now resolves to an open document
- **AND** a metadata-only path cannot become a program source through that alias, and a link outside the installed package cannot authorize metadata
- **AND** a notification for the physical file verifies every previously observed source name for it, even when a new program resolves that path to a different open file

#### Scenario: A hidden contributor changes

- **WHEN** a file model without a tab changes and the file contributes to a resident
- **THEN** the edit disallows local reuse there without scheduling idle analysis or becoming a root or overlay
- **AND** the next eligible acquisition cannot accept canonical text known to be stale, and unrelated models or virtual URIs do not trigger reconciliation

#### Scenario: Unaffected issues survive a local publication

- **WHEN** A and B have an issue of the same code and a verified local edit fixes A alone
- **THEN** coverage reports one remaining issue and no recovery, without relabelling a template result from the prior generation
- **AND** a late change to B's live version rejects publication without advancing accepted history

### Requirement: Freshness of multi-file editor features

Each feature SHALL validate the requesting document, contributing inputs, owner, revision and adopted generation through its final return. Neither cached results nor batch scheduling MAY bypass the trigger, independence, residency or synchronization guarantees.

#### Scenario: Independent work and deferred changes

- **WHEN** a referenced project changes under `onSave` while an independent project has accepted results or a pending deadline
- **THEN** dependent features remain unavailable until an eligible trigger and neither a request nor an external event releases the unsaved edit
- **AND** the independent project retains its results and deadline with zero extra starts or checks caused by that change

#### Scenario: A dependency changes without a tab

- **WHEN** an external edit, creation or removal changes a contribution while A and B remain open
- **THEN** obsolete results are withdrawn, Problems update automatically after synchronization and both consumers' next queries agree with that generation
- **AND** evidence in another resident cannot excuse a missed membership change and duplicate settled notifications cause no duplicate publication

#### Scenario: Ownership changes across queries

- **WHEN** a document closes and reopens at the same version, configuration changes its association, a project is evicted or the server restarts during a request
- **THEN** the old request cannot return stale results, including after an asynchronous target read
- **AND** the replacement uses current canonical inputs, no background model starts analysis, and warm queries resume only after valid publication

### Requirement: Resident discovery across editor reconciliations

The host SHALL retain eligible discovery state for the same resident workspace, connection and canonical project across open, edit, save and close. It SHALL reconcile the complete tracked set on each existing trigger. Only current open project inputs may receive template results. Reusable discovery data MUST NOT authorize stale diagnostics or provider responses.

#### Scenario: Open and revisit a second consumer

- **WHEN** a resident project has A open, B opens in the same project, B closes and later reopens while A remains open
- **THEN** the host uses the same registry lifetime and preserves verified unaffected component records across those transitions
- **AND** closing B immediately clears its diagnostics and excludes it from template checks while its declarations may still contribute through the current program
- **AND** reopening B uses its new document lifetime and current text even when the version number repeats

#### Scenario: Save or discard an unsaved change

- **WHEN** a changed contributing file is saved or closed without saving while a dependent consumer remains open
- **THEN** the host verifies the server's saved or restored state before publishing the consumer, including after a deferred edit under `onSave`
- **AND** no superseded result can restore the old overlay, diagnostic or hover type

#### Scenario: Residency or association ends

- **WHEN** the last tracked input leaves a project, its runtime is evicted, a file changes canonical project or the server reconnects
- **THEN** the host never transfers records, pending publications or references to a different owner, even if native identifiers repeat
- **AND** a replacement owner starts from current canonical evidence within the configured residency limit

### Requirement: Synchronization before server discovery

The host and core SHALL verify required open consumer text on the same canonical program used for discovery before expensive collection. They SHALL check known contributing sources as early as their membership permits and complete contributor validation before committing a successor. Existing bounded retries, cancellation and full publication checks SHALL remain in force.

#### Scenario: A required consumer lags behind the editor

- **WHEN** the first candidate has an older consumer text and the next candidate matches
- **THEN** the host releases the first candidate without graph construction, registration indexing or template checks and admits only the matching candidate
- **AND** persistent lag reports unavailability without serving stale results or writing document changes to the server

#### Scenario: A contributor is identified during preparation

- **WHEN** the consumer matches but discovery identifies a tracked contributor whose required text is missing or stale, including a referenced source
- **THEN** the candidate cannot commit and its diagnostics and coverage cannot publish
- **AND** a tracked file proven unrelated to the selected program need not be present in that program

#### Scenario: An edit overtakes a synchronized refresh

- **WHEN** a newer document revision arrives after synchronization but before editor publication
- **THEN** the host rejects publication for the superseded run, keeps accepted coverage history intact and withholds stale features until a current result is accepted

### Requirement: Selective reconciliation across residents

The host SHALL account for the complete tracked input set in every resident project. A change SHALL invalidate only results that may depend on it. The host MUST preserve current results and skip analysis for demonstrably unaffected documents. It SHALL treat uncertain influence as possible dependence, including through program membership, references, registrations, ambient declarations and configuration.

#### Scenario: An independent project receives an edit

- **WHEN** independent projects A and B have current results and B receives a burst of unsaved edits under `onType`
- **THEN** B runs once for the latest input after the coalescing deadline and A receives zero additional analysis starts and zero additional template checks
- **AND** opening, saving or closing B without another change affecting A does not withdraw or recheck A

#### Scenario: A separate project has pending or running work

- **WHEN** A has a pending deadline, a due run or an in-flight check and an independent B changes
- **THEN** A keeps its deadline or execution, including maximum wait and provider promotion, and can publish once if its own inputs remain current
- **AND** B cannot cancel, postpone or duplicate that work

#### Scenario: Deferral is limited to affected results

- **WHEN** an unsaved edit in B is deferred under `onSave`
- **THEN** no analysis starts for the edit and providers cannot promote work for B or a dependent A
- **AND** an independent resident remains usable and a provider there cannot release B's deferral
- **AND** the next eligible tracked open, save or close reconciles the complete latest state, including all deferred contributors

#### Scenario: Contributors cross project boundaries

- **WHEN** a tracked file contributes to A and B through a project reference, shared membership, a registration in another root or a global declaration, even if its default project is different
- **THEN** each affected resident loses stale results and refreshes on its eligible trigger with all current tracked inputs, including other unsaved changes
- **AND** an independently verified resident C receives no analysis for that edit

#### Scenario: Configuration or routing changes invalidate the proof

- **WHEN** a configuration, reference, resolution target or default association changes so that a formerly independent file can affect A
- **THEN** the host revalidates ownership and contribution before trusting A again, including when A's own text and version did not change
- **AND** missing or ambiguous evidence cannot be used to skip invalidation

### Requirement: External changes to contributing files

The host SHALL detect changes to contributing files on disk without requiring an open tab, consumer edit, provider request or settings change. It SHALL refresh affected residents against synchronized Native Preview state in either mode, respecting deferred unsaved edits and current editor buffers. Background models alone MUST NOT initiate this work or become analysis roots.

#### Scenario: A contributor changes without a tab

- **WHEN** a contributing source or declaration is edited on disk and no affected unsaved input is deferred
- **THEN** the host withdraws obsolete results and automatically checks the unchanged consumer once the server reflects the change within the synchronization bound
- **AND** duplicate notifications for the same settled change do not cause duplicate accepted analyses and the contributor receives no template results

#### Scenario: A file disappears and returns

- **WHEN** a contributing source is deleted and then recreated or replaced while the consumer remains open
- **THEN** stale declarations are unavailable during the gap and the latest verified state restores current results
- **AND** a late read or notification from the earlier state cannot overwrite the replacement

#### Scenario: A disk event overlaps deferred edits

- **WHEN** a dirty tracked input and an external disk change affect the same consumer under `onSave`
- **THEN** the external event cannot release the deferred edit or overwrite the tracked text
- **AND** the next eligible trigger reconciles both changes, including restored disk text after a discard

#### Scenario: A background model is loaded

- **WHEN** VS Code loads, changes or retains an unrelated text model with no visible tab and no contributing disk change
- **THEN** no analysis root, project activation, refresh or template check is added

### Requirement: Ownership of affected results

The host SHALL validate the current owner, revision, generation and all contributing input lifetimes and changes through final publication and provider return. Superseded success, cancellation, failure or cleanup MUST NOT alter a newer publication, provider availability or accepted coverage history.

#### Scenario: An unchanged consumer outlives two dependency revisions

- **WHEN** a newer dependency revision has been accepted and an older result, request, disk read or error settles with the same consumer version
- **THEN** the newer Problems and provider results remain current and the superseded operation publishes no findings, failure or coverage transition

#### Scenario: Ownership ends and returns

- **WHEN** an affected project is evicted or disconnected while a tracked or disk input changes
- **THEN** background events cannot recreate the evicted runtime and its prior subscriptions and work cannot act on a replacement
- **AND** reactivation verifies the latest tracked and disk contributions before publication even if project identifiers or document versions repeat

#### Scenario: Real host work counts

- **WHEN** the same controlled edit and reversal run in independent and referenced fixtures in an isolated Extension Development Host under each trigger policy
- **THEN** recorded per-project starts, template checks and accepted publications demonstrate zero extra checks for independent consumers and a current refresh for each eligible dependent change
- **AND** the fixture distinguishes synchronization attempts from template checks and observes a fresh canonical snapshot for an external edit

### Requirement: Freshness of external metadata inputs

The editor SHALL observe relevant supplemental inputs and missing candidates for resident consumers, including artifacts outside open tabs and the TS7 file set. It SHALL reconcile affected views under existing trigger and publication rules, reject superseded answers and release observations when no longer needed.

#### Scenario: An unopened dependency is rebuilt

- **WHEN** a JS-only rebuild changes an attribute alias while the consumer and its declaration stay unchanged
- **THEN** the next eligible reconciliation updates Problems, completion, hover and definitions consistently
- **AND** an earlier pending response cannot reintroduce the old alias or advance coverage history

#### Scenario: Two projects observe different package instances

- **WHEN** one linked dependency is redirected, or a previously missing manifest appears for one project
- **THEN** affected consumers refresh and a project with verified independent inputs retains current results
- **AND** the host never creates a resident dependency project to recover those facts

#### Scenario: Eviction and reconnect

- **WHEN** the last dependent view is evicted or the editor server restarts during a supplementary read
- **THEN** obsolete observers and pending publications cannot update the replacement view
- **AND** reopening the consumer uses current artifact evidence

#### Scenario: An installed artifact stops being verifiable and recovers

- **WHEN** a resident consumer's independently applicable CEM mapping remains while an installed module becomes unreadable or is replaced with unsupported output
- **THEN** the next eligible reconciliation retains the manifest name, withdraws unproven conversion features and reports remaining gaps without clearing independent property results
- **AND** after access is restored and a refresh is triggered, or supported JS replaces that module, current results reflect only the verified configuration and clear the resolved gap
- **AND** a late response from either earlier view cannot restore its names or update the accepted coverage history

#### Scenario: A temporary JS Program finishes or is superseded

- **WHEN** recovery uses the Native Preview connection to collect framework metadata
- **THEN** it releases the independent snapshot after success, failure or cancellation and retains the consumer identity, inputs and leases
- **AND** only current serializable evidence can be published

### Requirement: Ownership of observed coverage gaps

The host SHALL check previous unresolved imports against the committed set of observed importers. For template gaps it SHALL use the owning consumer of each accepted template result. If an entire group disappears and any previous owner cannot be confirmed under observation, the host SHALL remove the group from accepted history without a coverage entry at any level. Only current evidence may appear in detailed logs.

#### Scenario: A template issue refers to a different file

- **WHEN** a gap in B's template result refers to another file that remains open and B leaves template analysis
- **THEN** that other file cannot establish recovery for B
- **AND** normal Output includes no new paths, ranges or specifiers and verbose details exclude the departed gap

#### Scenario: Import coverage cannot be established

- **WHEN** the last unresolved import disappears and the accepted result lacks reliable evidence that its importer was checked
- **THEN** the host drops that group silently without claiming recovery

#### Scenario: Resident lifetime ends

- **WHEN** the last project input closes, the project is evicted or the server restarts
- **THEN** disposal emits no coverage transition and drops the project's observed owners with its summaries
- **AND** the next resident starts with independent history even when native identifiers repeat

### Requirement: Current and bounded navigation inputs

The host SHALL consult declaration maps only for eligible definition targets and bound local reads, parsing and retained data. It SHALL validate the declaration, map and source used for a link through final delivery, including live editor versions. Navigation MUST NOT fetch remote resources, execute package code, expand the consumer program or affect accepted analysis history.

#### Scenario: An open source has unsaved edits

- **WHEN** the saved source matches the mapped location but an open file-backed buffer has moved the member and invalidated that location
- **THEN** a current request preserves the declaration link and never returns a stale range from disk
- **AND** restoring the original text permits source navigation again without restarting, even after close and reopen with a repeated version number

#### Scenario: Only the map or source changes

- **WHEN** a map is created, replaced, removed or restored, or its source changes with identical declaration bytes
- **THEN** the next request uses current evidence, including recovery from a previous miss
- **AND** a cached source location cannot survive a changed mapping, different package resolution or redirected link

#### Scenario: A request becomes obsolete

- **WHEN** the origin changes, the user cancels, the accepted project or server is replaced, or the request is superseded during navigation
- **THEN** the obsolete request returns no links, including fallback links
- **AND** late completion cannot alter a newer response, Problems or coverage history

#### Scenario: A navigation input changes during verification

- **WHEN** a source or map changes during a request whose origin and canonical evidence remain current
- **THEN** the host verifies the current candidate again within its budget or preserves the canonical declaration link
- **AND** unrelated targets keep their independently verified locations

#### Scenario: An input would require an unsafe or excessive read

- **WHEN** a map or source refers to a remote resource, a non-file device, an escaping symlink outside permitted roots or data exceeding the documented limits
- **THEN** the host declines the unsafe read and retains the valid declaration link
- **AND** it never opens a document or launches a dependency project to inspect that candidate

#### Scenario: Several consumers share a dependency

- **WHEN** consumers alternate diagnostics, hover, completion and definition on the same installed library
- **THEN** only definition may require navigation inputs and repeated targets within a request share reads and parsing
- **AND** unchanged warm lookups reuse validated results without repeated full reads, parsing or new TypeScript projects

### Requirement: Independent resident work while requests drain

The server-backed host SHALL allow up to two distinct resident runtime owners to perform analysis or interactive work concurrently per coordinator. Same-owner work MUST remain ordered until underlying operations settle. Exclusive residency and teardown operations MUST preserve the configured limit on live and creating sessions.

#### Scenario: An editor cancels a hover after the native result

- **WHEN** delivery of an A hover is held, the caller cancels and an independent B has a current result
- **THEN** the cancelled caller receives no hover, B can complete a current hover and a scheduled check before A is released, and late delivery cannot publish
- **AND** a following A request waits for the underlying operation to settle, including any enrichment, while additional work respects the concurrency bound

#### Scenario: An owner leaves during a request

- **WHEN** eviction, closure, disposal, disconnect or restart occurs during pending work
- **THEN** within a coordinator the owner retains its slot and leases until settlement and disposal, outstanding work cannot publish stale results and a replacement uses only its own state
- **AND** an eligible replacement can start after release even after a failed task

#### Scenario: Reopening, saturation and replacement

- **WHEN** the last A tab closes at capacity one and reopens with the same project key and version
- **THEN** its new session waits for the former owner to drain and release within that coordinator
- **AND** a replacement connection has independent capacity and can start while its predecessor drains after a disconnect, including forced client closure on a dead pipe

#### Scenario: The overlap bound is reached

- **WHEN** A and B hold both execution slots with A2 and C queued and B fails
- **THEN** C can start while A2 remains behind A, and the failure cannot poison later work

### Requirement: Continuous observation of ordinary editor revisions

The editor SHALL account for observed file changes independently of their location, syntax and publication status. A scheduled update of a live resident SHALL validate its contributing documents in one canonical acquisition per attempt. It MUST NOT reacquire a project per unchanged tab solely because an edit is outside a template.

#### Scenario: An edit outside existing markup

- **WHEN** a user edits ordinary TypeScript, creates a first template, changes several regions, undoes a change or pauses while typing incomplete syntax
- **THEN** the update still identifies the actual changed input or inputs against the last committed program
- **AND** analysis of unaffected project dependencies does not restart because of the location of the caret
- **AND** the current diagnostics and eligible providers agree with analysis on the current text

#### Scenario: The editor coalesces changes and saves

- **WHEN** several changes in one or more tracked files are coalesced, formatted on save, saved under either trigger policy or superseded before publication
- **THEN** the next eligible acquisition accounts for all committed and outstanding edits without releasing deferred changes prematurely
- **AND** an identical save verifies current ownership, text and observation without repeating discovery or a previously accepted rule pass only when the entire resident is unchanged since full acceptance
- **AND** saving unchanged B under `onSave` still reconciles an outstanding edit to A when that edit affects the resident
- **AND** duplicate disk notifications cannot release a deferred edit or discard another observed change

#### Scenario: Shared changes outlive an intermediate commit

- **WHEN** A changes a property type and commits a new program, then a later edit to A cancels the checks before B receives its new result
- **THEN** the next current publication still checks B against the changed API including when B has no import of A or had no previous error
- **AND** no intermediate, rejected or partial publication changes accepted coverage or makes stale queries current

#### Scenario: A local implementation and a shared signature

- **WHEN** A and B have current diagnostics and a method implementation in A changes without changing observable semantics outside A
- **THEN** proven independent B needs no rule pass and retains its verified findings
- **AND** when A instead changes an inferred return type, registration, inherited API or global input, every potentially affected consumer is reconciled in one batch

#### Scenario: Subscriptions survive a verified update

- **WHEN** a local update is followed by the replacement of an observed source or metadata artifact with a link to an editor document
- **THEN** the prior observation includes the original physical identity and the replacement cannot be suppressed as a duplicate save
- **AND** changes of scope, project, configuration, resolution or connection cannot inherit observation from a different owner

#### Scenario: An import changes membership during an interactive edit

- **WHEN** a new import brings in another source, a change arrives while the previous program is retiring, or the next edit supersedes rule evaluation
- **THEN** the live subscription retains its pre-event targets until its successor takes over and a replacement cannot go unnoticed during handoff
- **AND** a verified, continuously observed successor can be the basis for the next edit even when membership changed and its rules were cancelled
- **AND** all outstanding consumer checks still run before current publication
- **AND** resolving a concurrent unrelated tab for admission cannot repeat physical lookups for the retained membership or bypass the work counters

#### Scenario: A linked dependency and a new shared file

- **WHEN** a tracked JavaScript document names a contributing package artifact through a different directory link
- **THEN** a change, save or close reconciles its current text in the permitted package without making it a project root
- **AND** a tracked notification only counts as a duplicate for a resident that already knows the input
- **AND** creating a source under a shared configuration glob still updates an affected resident which has not seen the file yet, even if a different project already owns its tab

#### Scenario: An installed artifact changes without a workspace notification

- **WHEN** a resident desktop project observes an installed JavaScript or manifest file on a local disk and the workspace glob skips the first replacement
- **THEN** a directory observation still invalidates the dependent project and restores verified bindings on the next replacement
- **AND** overlapping notifications for one disk version do not require multiple complete analyses
- **AND** ordinary input does not poll artifacts and disposing the last owner releases the subscription

#### Scenario: An ancestor directory serves only package lookups

- **WHEN** a configured project observes a parent directory for a manifest, package candidate or link and an unrelated source appears beside the project
- **THEN** a supplemental directory notification alone cannot invalidate its current results when the compiler root selection and module lookups exclude that location
- **AND** the same directory can remain relevant to another resident without leaking that resident's work to the first
- **AND** the named lookup inputs, their physical aliases and the links themselves remain observed
- **AND** duplicate notifications about a directory link with unchanged identity and target cause no analysis, while replacing that link still revalidates the inputs behind it

#### Scenario: The first source outside a workspace appears

- **WHEN** a source appears in an observed directory that can satisfy a root pattern, project reference, missing source or module lookup, including a previously unresolved relative import
- **THEN** the affected resident reconciles that change even if the directory previously had no selected source
- **AND** the workspace watch, uncertain configurations, incomplete graph evidence and pending acquisitions retain conservative invalidation
- **AND** a physical event for the first declaration in a linked package also verifies the observed logical lookup, while a symlink of a single manifest cannot imply that siblings are linked

### Requirement: Relevant interactive work

The editor SHALL avoid starting or advancing project work for a position known to be outside supported templates. It MUST preserve automatic names, immediate eligible requests and current version checks, including during pending analysis.

#### Scenario: A method follows a template

- **WHEN** the caret is in ordinary method code after a previously accepted template and the editor requests hover, definition or completion at a known non-template position
- **THEN** that request neither promotes pending analysis nor acquires a snapshot or runs template rules
- **AND** a valid request in current markup, including a new or nested template, still works

#### Scenario: An observed change has a shared semantic impact

- **WHEN** a caller is waiting for binding names in current markup, the canonical successor has validated the changed inputs and every contributor is current
- **THEN** available binding names from that generation can be delivered before unrelated enrichment or rules even when several consumers need checking
- **AND** a missing receiver, a need to enrich that receiver, deferred edits, stale input and uncertain observation can never use this permission
- **AND** diagnostics, value completion, hover and navigation retain their publication requirements

### Requirement: Correlated work summaries in debug Output

At `debug` the extension SHALL identify the initiating action and file, the work performed, the elapsed time and the outcome for analysis and provider operations. Correlation SHALL keep shared work distinct from a request waiting on it. Summaries MUST exclude source text and avoid instrumentation in normal mode.

#### Scenario: Open and type

- **WHEN** a user opens a consumer, types several characters, saves and closes it
- **THEN** the log identifies document events, versions, affected residents and which revisions ran, coalesced or were deferred
- **AND** each executed run reports the reason, acquisition attempts, files examined, import checks, index and registration work, semantic collection, dependency parsing, template work and acceptance or failure
- **AND** a fallback explains why broad work was required and a cancelled attempt cannot be reported as a successful update
- **AND** a bounded list identifies the consumers actually checked with their total, and the log distinguishes logical checks from transport and unavailable measurements from zero

#### Scenario: Inspect a feature

- **WHEN** the user requests hover, definition or completion on a current document or while a revision is pending
- **THEN** debug output identifies the kind, file, position, outcome, duration and related project revision
- **AND** it distinguishes a prepared response, an ordinary query, additional enrichment or rechecking, and an irrelevant or cancelled request
- **AND** counters count actual work without attributing another resident's operations or counting shared analysis twice
- **AND** `packageProbes` counts filesystem existence checks for package owners and importer scopes separately from native module resolutions

#### Scenario: Concurrent operations at one position

- **WHEN** two requests of the same kind at the same position share work in one revision, one caller cancels and a separate resident runs
- **THEN** each request has its own identifier and terminal outcome and can be correlated with the shared run and its initiating or coalesced events
- **AND** the request distinguishes waiting from its own work, and can report empty results, lookup counts and cache use without claiming the editor displayed the response
- **AND** the run can report zero fresh resolutions on a graph with a nonzero historical fallback count

#### Scenario: Disable tracing

- **WHEN** logging changes from debug to normal while analysis or a provider request is in flight
- **THEN** subsequent operations do not start diagnostic counters or timers and no late debug summary is emitted in normal mode

#### Scenario: Routing and admission overlap edits

- **WHEN** an opening document changes before ownership is known, or a request arrives while rules are running
- **THEN** debug summaries relate the edits to the correct document lifetime and the work of a prepared request to the shared run that served it
- **AND** when a save-only candidate first admits a contributor that was edited after the last trigger, that edit remains deferred until the next eligible trigger

#### Scenario: Coalesced changes and a newly inserted template

- **WHEN** two files change in one batch and the user requests binding names in the first file before diagnostics settle
- **THEN** any checked consumer with a fully available receiver can use the prepared response under the same validity guards
- **AND** inserting the first template can trigger ordinary automatic names before the old debounce deadline, without starting analysis for a known method position

### Requirement: Restored editor tabs and first interactive requests

The host SHALL analyze a restored, supported active document without requiring a focus change, save or keystroke. Restoring clean, inactive tab descriptors without text models MUST NOT force the editor to load each file. Live supported documents in tabs, dirty inputs and split editors remain subject to ordinary tracking and contribution checks.

#### Scenario: An editor restores several projects

- **WHEN** an active consumer is restored alongside clean inactive tab descriptors without loaded models
- **THEN** the active project receives its initial analysis without loading, routing or scanning the dormant files merely because they have tab descriptors
- **AND** when another tab materializes, its current document is tracked once, including when tab state and model availability arrive in either order
- **AND** a dirty inactive tab or a visible split with a loaded document retains its normal analysis and overlay behavior

#### Scenario: The editor asks for a feature during startup

- **WHEN** a provider receives a live request within plausible template markup before the current connection or the document's initial association finishes
- **THEN** it can join that bounded startup work and receive eligible manifest documentation from the first validated program or wait for the first current discovery result without another editor command, duplicate project analysis or unconditional project scan
- **AND** cancellation releases only the waiting request, and close, replacement, supersession, unavailability and disposal cannot deliver obsolete results or strand a request
- **AND** ordinary TypeScript text, unrelated documents and deferred save-only changes cannot start or promote analysis through that wait

#### Scenario: The editor model arrives after native initialization

- **WHEN** native initialization had to wait for a supported document and the first supported editor model becomes available without a further focus event
- **THEN** the host resumes initialization and analyzes the tracked document without another action
- **AND** a late association for a different tab cannot take active-project priority from the current tab

#### Scenario: A user edits before the first publication

- **WHEN** an edit supersedes the first analysis and the user invokes a provider on the new version before the typing delay expires
- **THEN** the eligible pending check is promoted under the same rules as later requests, including after an interpolation containing a nested template
- **AND** a cancelled request and an edit deferred by the save trigger do not promote it

#### Scenario: Debug a request during initialization

- **WHEN** a provider waits for a connection or first publication in debug mode
- **THEN** the feature summary includes that wait in response time and identifies the startup portion separately, without charging the provider for shared analysis
- **AND** cancellation during connection can be distinguished from an ordinary empty result, even if an owning run is unavailable
- **AND** no timer or startup record is required in normal mode

### Requirement: Project-scoped rule updates

The editor SHALL keep the active rule profile and template results consistent with the accepted TS7 project. Reading or validating configuration MUST NOT become per-keystroke or per-feature work.

#### Scenario: A parent changes during analysis

- **WHEN** a root or inherited configuration switches the profile for two open files during a pending analysis, even though the plugin name is unchanged
- **THEN** only the latest verified profile may supply current results for those consumers and no finding from the obsolete policy survives the accepted publication
- **AND** another project's profile and accepted answers remain independent, including across default-project changes and reconnection

#### Scenario: Unchanged configuration during ordinary edits

- **WHEN** the active project and configuration remain continuously observed while a user edits a method or a template and requests completion, hover and definition
- **THEN** profile selection adds no configuration file reads, parsing, discovery traversal or repeated rule sessions
- **AND** the existing onSave deferral, cancellation, ownership checks and debug work accounting remain in force

#### Scenario: An exported configuration is redirected

- **WHEN** two package subpaths supply different JSONC profiles with the same plugin name and their export targets are swapped or restored without changing the set of program configurations
- **THEN** each saved change takes effect after synchronization with the owning TS7 project
- **AND** relevant package manifests and missing nearer candidates are observed as resolution inputs and only configurations belonging to the current program can supply profile values
- **AND** unprovable resolution falls back to defaults with feedback instead of retaining the previous policy
- **AND** unsaved JSON edits alone need no editor overlay

#### Scenario: The server keeps an old plugin object

- **WHEN** a saved configuration belonging to this program differs from its cached copy only in the analyzer entry and the current TS7 SDK independently confirms the saved JSONC
- **THEN** the editor can use the saved rule profile without modifying any server buffer or opening another compiler program
- **AND** a different non-analyzer plugin, inheritance edge, compiler option or source selection still requires a synchronized program
- **AND** a mismatch with the SDK, a malformed JSONC document or an unrelated file cannot supply replacement configuration evidence

#### Scenario: The policy changes before an interrupted publication

- **WHEN** the server commits the new program, runs checks under the new policy and publication is cancelled, rejected or partial
- **THEN** the new policy has not established a baseline for sibling reuse or warning deduplication
- **AND** the next successful publication checks all open consumers that lack current findings, including an unchanged sibling after a local edit or save

#### Scenario: An observed path changes during setup or through a link

- **WHEN** a root, inherited config, manifest or previously missing resolution candidate changes after the first read and before its watch takes over
- **THEN** the host rejects that candidate and cannot accept a profile from the stale read
- **AND** later saves, replacement or removal reported by physical path or directory link revalidate the corresponding config names used by TS7
- **AND** requests issued in parallel under a single program lease finish before it is released even when one read fails

#### Scenario: An old program survives a gap in observation

- **WHEN** a new observation starts while the project service still exposes an inherited configuration that is no longer readable or present
- **THEN** the old program text alone cannot establish the saved profile and a later synchronized configuration can recover
- **AND** changing between an inherited and an explicit analyzer entry can use SDK-confirmed settings only when the effective entries of all other plugins, including those masked by the local array, are unchanged

### Requirement: Document-scoped preload during startup

After validating the current TypeScript program and consumer source, the host SHALL consider the advertised manifest of the document's package and those of resolved direct static runtime imports before the first discovery commit. Preload MUST NOT broaden scope, block program acquisition, create another project, change scheduling policy or replace verified discovery.

#### Scenario: The workspace contains unused dependencies and restored tabs

- **WHEN** a supported local document opens in a tab with one directly imported package, an unused declared dependency, a type-only import, a dynamic import, unrelated sibling packages and dormant tab descriptors
- **THEN** preload considers its enclosing package and the direct runtime package only, without listing installed packages, following unrelated manifests or loading dormant models
- **AND** opening a split shares the document's lifetime
- **AND** dependency sources, excluded inputs and untrusted inputs cannot initiate this work

#### Scenario: A related package becomes apparent later

- **WHEN** a component can be reached only through a route that preload did not resolve
- **THEN** absence of early evidence leaves ordinary canonical resolution, project-wide registration indexing and lazy enrichment available
- **AND** resolving a different project, path or package revokes the incompatible provisional contribution without broadening the consumer program

#### Scenario: A provider starts waiting before the program is ready

- **WHEN** a provider starts waiting and the first TypeScript program becomes current for the live source before discovery commits
- **THEN** the request can finish using the program's template context and applicable CEM documentation without waiting for registration indexing or rules
- **AND** the eligible pending check is still promoted once where required, a miss retains the existing bounded wait and caller cancellation does not cancel shared work
- **AND** no answer establishes readiness, a successful analysis, coverage history or a reusable provider authorization

#### Scenario: The project already has a committed discovery view

- **WHEN** the first current discovery view commits, or another consumer joins a project with an existing discovery view
- **THEN** preliminary delivery stops for that resident project even if the rules are pending and some components are still indexed only
- **AND** the host retains applicable CEM contributions in the shared entries and uses the ordinary prepared and accepted query paths under their existing guards
- **AND** uncertainty about a resident project's current evidence cannot re-enable an unverified response

### Requirement: Freshness of manifest contributions

The host SHALL check that the document, project and contributing artifacts are current through delivery. Deferred inputs MUST obey the ordinary save policy. A closed document, superseded request or disposed project MUST NOT deliver obsolete documentation.

#### Scenario: A relevant artifact changes during a provider request

- **WHEN** a contributing package file or manifest is replaced while a completion or hover is pending
- **THEN** obsolete evidence cannot answer, including after a same-length replacement while an unchanged manifest overlay exists
- **AND** ordinary input refresh can supply current documentation

### Requirement: Configured project for standalone stylesheets

Standalone CSS and SCSS tabs SHALL request component metadata only upon evidence of a static custom-element receiver. The host SHALL use the compatible Native Preview connection and a configured project inside the tab's workspace folder. It MUST NOT create a config, spawn a compiler, open a hidden source tab or admit the stylesheet to a TypeScript program.

#### Scenario: A window opens only stylesheets

- **WHEN** a CSS or SCSS tab names an explicit `x-card` receiver and an existing ancestor `tsconfig.json` is available inside its workspace folder
- **THEN** the host requests the nearest such configured project from Native Preview even if no TypeScript tab is open
- **AND** the project's normal registration index makes unopened source-backed component declarations discoverable
- **AND** only components demanded by an explicit receiver are enriched for this stylesheet operation

#### Scenario: No demand or no project

- **WHEN** a stylesheet has no supported explicit custom-element receiver, no matching configuration or no compatible Native Preview connection
- **THEN** it starts no TypeScript project for stylesheets and returns no undocumented-part verdict
- **AND** its ordinary language providers remain available

#### Scenario: Multiple stylesheets or configurations

- **WHEN** tabs demand metadata from two configurations, including equal tag names in different roots
- **THEN** each uses its own canonical project and multiple tabs using one configuration share one registry lifetime
- **AND** TypeScript and JavaScript documents still use their native default projects independently of stylesheet associations

#### Scenario: Metadata changes or the last tab closes

- **WHEN** contributing project input changes, a connection is replaced, a stylesheet changes version or its tab closes
- **THEN** the previous context cannot publish a completion or diagnostics and eligible open tabs are reconciled
- **AND** the last tab's release closes the stylesheet's Native Preview project claim without releasing any TypeScript editor's claim

#### Scenario: An open TypeScript project is deferred

- **WHEN** an unsaved metadata edit is deferred under `onSave`
- **THEN** stylesheet requests cannot open another project to bypass the deferral
- **AND** a save allows the new part names to become available
