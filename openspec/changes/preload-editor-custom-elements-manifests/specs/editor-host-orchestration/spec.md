## MODIFIED Requirements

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
- **AND** cancellation during connection can be distinguished from an ordinary empty result, even if no analysis run is associated with the provider request
- **AND** no timer or startup record is required in normal mode

## ADDED Requirements

### Requirement: Document-scoped preload during startup

After validating the current TypeScript program and consumer source, the host SHALL load manifests for the document's package and its resolved direct static runtime imports while discovery proceeds. Preload MUST NOT broaden scope, block program acquisition, create another project, change scheduling policy or replace verified discovery.

#### Scenario: The workspace contains unused dependencies and restored tabs

- **WHEN** a supported local document opens in a tab with one directly imported package, an unused declared dependency, a type-only import, a dynamic import, unrelated sibling packages and dormant tab descriptors
- **THEN** preload considers its enclosing package and the direct runtime package only, without listing installed packages, following unrelated manifests or loading dormant models
- **AND** opening a split shares the lifetime and a background model, dependency source, excluded or untrusted input cannot initiate this work

#### Scenario: A related package becomes apparent later

- **WHEN** only a relative barrel, transitive base, unresolved direct import or unopened project root reaches a component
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

### Requirement: Scope, freshness and cleanup of manifest contributions

The host SHALL validate document lifetime, text revision, workspace, connection attempt, association, resident lifetime, committed view when present and contributing artifact revisions through delivery. A deferred input, failure, supersession, lost observation or disposal MUST NOT authorize stale responses. The host SHALL release preload resources when no eligible document or resident project uses them.

#### Scenario: A relevant artifact changes before or after association

- **WHEN** a package file, advertised manifest, missing nearer candidate, linked path or dependent input changes during loading, subscription handoff or a request
- **THEN** obsolete evidence cannot answer, including after a same-length replacement, removal, recreation or redirection
- **AND** current supported inputs can supply refreshed documentation, and verified metadata changes retain ordinary automatic reconciliation
- **AND** unaffected residents and settled unchanged inputs require no repeated parse or template pass solely for preload

#### Scenario: A new lifetime has the same identifiers

- **WHEN** a document closes and reopens at the same version, residency is lost and regained on the same runtime object, the default project changes or a server reconnects with repeated identifiers
- **THEN** no pending result, watch, cleanup or cached authorization from the earlier lifetime can act on its successor
- **AND** another workspace folder with an equal relative path or a separate project using the same physical manifest retains its own evidence

#### Scenario: Activation, deferral and shutdown bound work

- **WHEN** a document or possible contributor changes under save-only deferral, the SDK becomes unavailable, an input loses eligibility or the extension stops
- **THEN** no provisional answer bypasses deferral or the unavailable state and neither a request nor a disk event releases deferred work
- **AND** obsolete requests settle, unused observations and retained data are released, and deactivation drains the work started by the extension without stopping the external server
- **AND** debug output distinguishes preliminary responses from verified work and normal logging starts no diagnostic measurement
