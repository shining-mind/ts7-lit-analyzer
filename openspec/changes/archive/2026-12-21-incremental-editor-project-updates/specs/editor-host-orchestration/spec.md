## ADDED Requirements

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
- **THEN** it can join that bounded startup work and use its first current result without another editor command, duplicate project analysis or unconditional project scan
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
