## MODIFIED Requirements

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
