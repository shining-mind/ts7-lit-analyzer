## ADDED Requirements

### Requirement: Shared performance workloads

The workspace SHALL run current workloads through one registry for both `test:perf` and `perf:compare`. Each workload SHALL verify its useful result and define its own operations, repetitions and instrumentation. Product actions and assertions used by E2E SHALL be reusable without a Vitest runtime.

#### Scenario: Exercise a saved edit

- **WHEN** a contributor selects `cli-catalog` in either mode
- **THEN** the same saved files, replacement burst, diagnostics and exit statuses are checked against the selected CLI
- **AND** the two process intervals exclude workspace preparation and correctness assertions

#### Scenario: Measure the products and focused controls

- **WHEN** a contributor selects the current full suite
- **THEN** it covers full and selective CLI analysis, real editor startup, typing, completion, hover, navigation, disk updates, discovery and memory using the prepared reference project
- **AND** named core, parser, scaling and focused editor controls retain their independent work and timing assertions
- **AND** an absent historical directory has no effect on the selection

#### Scenario: Inspect fixed workload sizes

- **WHEN** a contributor runs parser, batch, consumer or declaration metadata controls
- **THEN** the scenario selects its own fixed sizes and preserves each measurement separately
- **AND** results identify the input factor, median time ratio where defined and absolute time increase on each side
- **AND** disproportionate growth is a reason for investigation independent of the comparison between revisions

#### Scenario: Preserve selective CLI analysis on a broad project

- **WHEN** a contributor runs `cli` without the historical fixture
- **THEN** the CLI checks the same single bad binding with two explicit roots, a small configured project and a configured project with 27 additional roots including the Material Web barrel
- **AND** the measured process excludes project generation and reports work separately for each scope
- **AND** the manual historical study retains the original helper graph and unselected dependency controls

### Requirement: Comparable revision inputs

A paired run SHALL build the selected products in isolation and execute alternating serial pairs with one frozen current harness and reference input. It SHALL keep instrumented observations out of timed samples.

#### Scenario: Compare a pre-edit state

- **WHEN** a contributor captures a working tree with existing edits and later compares that snapshot with another working tree or a commit
- **THEN** the original edits are preserved in the snapshot and each build resolves its own workspace packages
- **AND** adding an example or changing the driver affects both sides equally
- **AND** temporary builds are cleaned up on success or failure

#### Scenario: Refuse incompatible evidence

- **WHEN** product dependencies, SDK, required driver APIs, operations or sample shapes are incompatible
- **THEN** the report explains the mismatch and gives no relative speed verdict for that comparison

### Requirement: Local performance decisions

The workspace SHALL expose equivalent terminal and machine-readable evidence for local selections, checks, measurements and comparison decisions. The policy SHALL distinguish failed contracts from relative speed and leave acceptance to the reviewer.

#### Scenario: Inspect or replay a result

- **WHEN** a run finishes
- **THEN** it identifies the command, selected inputs, workload, environment, samples, dispersion, applicable tail and counters
- **AND** a paired result includes both endpoints and changes in milliseconds and percent where defined
- **AND** a single run produces no relative performance claim

#### Scenario: Render saved evidence

- **WHEN** a contributor redirects a performance run or requests JSON explicitly
- **THEN** standard output contains a single versioned JSON report, including on a failed check, with progress and build output kept separate
- **AND** the same report can be rendered as Markdown or a terminal summary from a file or standard input without preparing fixtures or launching products
- **AND** paired reports show the two medians and paired deltas separately from the two pooled p95 values and their deltas
- **AND** missing tails and undefined percentages are never displayed as zero

#### Scenario: Distinguish noise and sustained changes

- **WHEN** paired measurements cross an absolute and relative threshold or exhibit high dispersion
- **THEN** an independent repeat is considered before reporting a sustained improvement or regression
- **AND** small differences within tolerance are stable and conflicting or insufficient evidence is inconclusive

#### Scenario: Enforce correctness first

- **WHEN** a trial returns incorrect diagnostics, violates a deterministic work budget or fails to execute
- **THEN** the run reports a failure and exits unsuccessfully even if its timings were faster
- **AND** only deliberately omitted scenarios are reported as skipped, with a reason

#### Scenario: Select affected workloads

- **WHEN** a contributor requests selection by changed files
- **THEN** changes in discovery and core reach downstream hosts, CLI formatting selects CLI workloads and editor orchestration includes typing and disk updates
- **AND** documentation-only work may omit measurements, unknown impact widens coverage and every choice is explained
- **AND** historical comparisons require an explicit request
