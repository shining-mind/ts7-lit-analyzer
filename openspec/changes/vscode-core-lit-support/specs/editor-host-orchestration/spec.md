# Spec Delta

## ADDED Requirements

### Requirement: Batch analysis of current editor consumers

The server-backed editor SHALL submit each scheduled analysis or required interactive refresh as one ordered multi-file analysis of that resident's eligible open consumers. It SHALL reconcile the complete tracked and external input set independently of template selection and display diagnostics only from a fully validated final generation. A local output failure SHALL NOT discard other verified diagnostics or count as a fully accepted publication.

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
