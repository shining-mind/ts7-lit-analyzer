## ADDED Requirements

### Requirement: Reproducible editor change and work controls

The workspace SHALL test warm project updates using real canonical programs, independent work counts and an Extension Development Host. It SHALL detect accidental dependence on project size, stale results and regressions in response time separately.

#### Scenario: Exercise an ordinary TypeScript editing session

- **WHEN** a configured project contains a global map, unrelated declarations and packaged dependencies and the editor changes TypeScript before and after a template, types incomplete code, repairs it, changes an API, edits markup and repeats queries
- **THEN** the fixture verifies current results and meaningful timing limits separately from discovery counters
- **AND** ordinary work is bounded by the changed sources and necessary consumers, with unchanged dependencies, import checks, transfers and registrations observed independently
- **AND** timed runs exclude instrumentation and retain existing template, deletion, automatic and cold controls

#### Scenario: Increase unrelated project size

- **WHEN** the same representative edits run with different numbers of unrelated files and components
- **THEN** unchanged sources do not cause additional metadata queries, import checks, framework scans or declaration collections on each edit
- **AND** the tests verify both a bounded edit and a real semantic change against fresh results along with an independent identity control
- **AND** counters distinguish actual module, edge, export and framework visits from membership listing and materializing the public result

#### Scenario: Audit activity in a debug log

- **WHEN** the extension runs a debug session with open, edit, unchanged query, navigation, overlapping requests, cancellation and save
- **THEN** the captured work summaries distinguish the responsible files, useful results and skipped work
- **AND** tests verify representative work counts against independent observations and verify that normal logging omits the new tracing and instrumentation while retaining lifecycle, error and coverage events

#### Scenario: Reproduce the editor workload locally

- **WHEN** a contributor runs the preparation command with a new or empty destination and the pinned fixture dependencies installed
- **THEN** it creates a runnable local workspace with independent consumers, a configurable unrelated graph and compiled packages without contacting external services or replacing existing files
- **AND** the manual and automated cases cover an inherited component across package exports, declaration and source navigation, JS binding recovery, independent manifest evidence and a conflict with confirmed JS
- **AND** source navigation does not add the upstream TypeScript source as a consumer input

#### Scenario: Verify release behavior

- **WHEN** the complete extension is installed in a separate profile
- **THEN** the editor still provides working diagnostics, hover, navigation and completion with a current SDK
- **AND** a separate CLI run over the saved sources checks selection, diagnostic rules, messages, ranges, incomplete coverage and status independently of unsaved editor text

#### Scenario: An independent editor comparison

- **WHEN** a contributor has local copies of both extensions, the selected editor and the pinned fixture packages
- **THEN** the report provides commands to run both analyzers serially in new profiles on the same public workload with a configurable graph, real Material Web imports and compiled inherited components
- **AND** reported samples require the expected name and replacement, distinguish cold, repeated and edited requests and disclose retries, timing boundaries and differences from the application workload

#### Scenario: Reload with already open editors

- **WHEN** a local editor test restores a window with an active consumer and additional project tabs in a separate profile
- **THEN** it checks passive analysis, first definition and event completion, tracks time from reload separately from opening a file, and confirms that inactive unloaded tabs cause no extra work before activation
- **AND** one run waits passively for the first publication and a separate run requests F12 and completion once during connection or routing without waiting for diagnostics or retrying
- **AND** the fixture includes at least one initially unloaded tab from a different project and checks that it is neither opened nor routed on behalf of the analyzer
- **AND** automated controls cover later activation of that tab, cancellation and pending association, and keep the installed editor test independent of the development extension

#### Scenario: Unrelated directory activity during typing

- **WHEN** a server-backed editor test creates an unrelated source alongside a project with local roots while ancestor lookup locations are observed
- **THEN** the edited project keeps its publication and no extra analysis is scheduled for that notification
- **AND** separate controls retain the first external glob match, missing relative imports, shared directory subscriptions and package replacement
- **AND** the controls distinguish an unchanged directory link from its replacement, a stale native program from a synchronized retry, and a declaration from a newly created higher priority source
