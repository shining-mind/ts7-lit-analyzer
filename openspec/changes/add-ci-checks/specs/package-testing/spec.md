# Spec Delta

## ADDED Requirements

### Requirement: Platform-specific Native Preview verification

The shared desktop test helper SHALL select the pinned Native Preview archive digest for the current operating system and CPU architecture. Integration, end-to-end, installed-extension and performance checks MUST apply the same verification before installing an archive.

#### Scenario: Use a matching Linux or macOS archive

- **WHEN** the contributor supplies the pinned VSIX for the active x64 or arm64 Node runtime on Linux or macOS
- **THEN** the helper validates the SHA-256 digest for that exact platform and architecture and uses the matching VS Code executable
- **AND** the editor runs with isolated extensions and user data on a local desktop or a Linux virtual display
- **AND** macOS background launching remains local to macOS

#### Scenario: Reject an unverifiable archive

- **WHEN** the target is unsupported or the archive is missing, corrupt, the wrong version or built for another target
- **THEN** setup fails before installation or editor startup and identifies the required target or missing input
- **AND** an archive path or a valid digest from another target cannot override platform selection

#### Scenario: Run on a headless Linux machine

- **WHEN** the editor suite runs with Xvfb and the required Linux tools
- **THEN** the real Extension Development Host and installed VSIX exercise the pinned SDK
- **AND** successful, failed and cancelled runs clean up their own desktop processes and disposable profiles
- **AND** desktop-independent unit checks require neither an archive nor a display

### Requirement: Interactive provider evidence

The shared performance tools SHALL expose provider wait and execution durations separately for measured interactive requests. Instrumented observations MUST preserve the identity and outcome of the request and remain separate from uninstrumented end-to-end samples.

#### Scenario: Inspect a real editor request

- **WHEN** a benchmark verifies an interactive completion, hover or navigation result
- **THEN** its report identifies the operation and separates time spent waiting for execution from execution time
- **AND** an artificial hold from a functional race test cannot contribute to performance evidence

#### Scenario: Reject ambiguous attribution

- **WHEN** a required request has no matching observation or matches only a cancelled or obsolete request
- **THEN** the run reports missing evidence for that operation
- **AND** it cannot substitute zero, an unrelated request or the whole client duration

### Requirement: Sustained memory coverage

The shared suite SHALL exercise a fixed sequence of repeated edits, removals and recovery in a single long-lived analysis session. It MUST verify useful results throughout the sequence and observe memory and process lifetime at comparable checkpoints.

#### Scenario: Exercise repeated changes

- **WHEN** a contributor runs the sustained scenario locally or as part of the full current suite
- **THEN** diagnostics reflect each transition and the report identifies the workload size, warm-up, repeated cycles, settled checkpoints and disposal
- **AND** Node heap and resident memory are distinguished from sampled native child memory
- **AND** subsequent trials start with independent sessions and projects

#### Scenario: Detect a lifecycle failure

- **WHEN** the session returns stale results, never settles or leaks an owned child past disposal
- **THEN** the workload fails even if the measured memory decreased

### Requirement: Shared resource comparison decisions

The paired runner SHALL classify designated resource metrics independently of latency using comparable repeated observations, an explicit noise policy and at most one independent confirmation. Local and automated consumers MUST receive the same decision and evidence.

#### Scenario: Confirm a resource increase

- **WHEN** paired observations confirm a resource regression under the shared policy and work contracts pass
- **THEN** the result identifies the affected resource, unit, process scope, checkpoints, sample counts, dispersion and changes on both attempts
- **AND** a faster timing result cannot cancel the resource regression

#### Scenario: Interpret a memory-only workload

- **WHEN** a workload measures resources without timing samples
- **THEN** a single run reports observations without a relative verdict and a valid paired run reports its resource decision without inventing a speed verdict
- **AND** conflicting evidence remains inconclusive and missing required samples or incompatible scopes prevent a valid comparison

#### Scenario: Replay the evidence

- **WHEN** a contributor renders a saved report locally
- **THEN** its human-readable views preserve the recorded provider and resource evidence and decisions without running the workloads again
- **AND** an older report without these fields cannot be mistaken for a newly verified comparison

## MODIFIED Requirements

### Requirement: Event-driven editor performance controls

The repository SHALL exercise a realistic edited component and verify work counts separately from uninstrumented timings. The performance check SHALL fail on a cascade of unchanged dependency work even if the final objects are reused. It MUST NOT compare an individual revision's latency against a fixed time limit. Only paired revisions can establish a relative speed change.

#### Scenario: Warm typing and deletion

- **WHEN** the editor inserts and deletes characters in tag, event, attribute and property names after analyzing a configured class with its own reactive field and a packaged dependency
- **THEN** each result is current and the control observes no project-wide metadata queries, registration or framework scans, unchanged module resolution checks or dependency JS parses
- **AND** cold, edited and unchanged requests are measured separately with median, p95 and variability, with sustained deletion and cancellation checked independently

#### Scenario: An external change follows local reuse

- **WHEN** the consumer is unchanged and a dependency changes after a sequence of local edits
- **THEN** the real editor refreshes its observations and reaches the same applicable result as a fresh analysis with the changed dependency
- **AND** CLI tests run independently of editor events and preserve status, selection, diagnostics and coverage

#### Scenario: Regression budgets apply to useful results

- **WHEN** the default typing benchmark runs in the real Extension Development Host
- **THEN** it checks the delivered item and replacement range and fails if a result, timing sample or required work counter is missing, invalid or violates a deterministic work contract
- **AND** time to a current completion is independent of the later verification of current diagnostics
- **AND** slow but valid cold, warm and deletion samples retain their medians and p95 for inspection without failing either side of a comparison

#### Scenario: Another keystroke follows the response

- **WHEN** the benchmark sends the next edit immediately after the previous valid answer, without waiting for rule completion, and then erases a binding name in a burst
- **THEN** the benchmark tracks the entire sequence including cancelled work, validates the final diagnostic state and measures the latency of each edit and of the final response from the last submitted edit

#### Scenario: A local comparison has both analyzers available

- **WHEN** the same source, positions and edits are exercised against the legacy plugin and the candidate in alternating fresh editor profiles
- **THEN** compare time to correct tag, event and property names separately for insertion and deletion, with the current version and replacement checked
- **AND** require lower median and p95 edit latency for each common case and report cold and unchanged controls separately
- **AND** a missing, incorrect or unmeasured result cannot count as a win

#### Scenario: Delete a complete binding

- **WHEN** the driver erases a full binding including a property read interpolation at key repeat speed, crossing a maximum-wait boundary
- **THEN** the editor reaches a correct final state without rebuilding unchanged dependencies, consuming a stale checker handle or postponing the next eligible update indefinitely

#### Scenario: New component demand and stable membership

- **WHEN** an edit first requests properties of an indexed dependency, or a scoped package export switches between two existing declaration files behind a nested manifest
- **THEN** the host verifies the new name and range and measures newly demanded collection separately from repeated work
- **AND** the redirect test verifies identical program membership and observes both directions without saving or editing the consumer

#### Scenario: An automatic suggestion becomes available

- **WHEN** an active editor receives a binding prefix after whitespace, an event marker, a property marker or a toggle marker before earlier work finishes
- **THEN** measure the last character through the verified provider list requested by the extension's automatic continuation, including its delay
- **AND** a missing handoff, incorrect name, incorrect replacement, extra project discovery or a missing measurement fails the typing check
- **AND** the measurement excludes rendering and physical keyboard input

#### Scenario: An edited literal with a second tab open

- **WHEN** the real host replaces a literal in A after A and B have both reported binding errors
- **THEN** the editor discovery control verifies the new Problems text in A, the unchanged error and range in B, one analysis of A alone and the absence of fresh resolution, dependency collection and registration scans

#### Scenario: The host and core share markup name syntax

- **WHEN** an isolated consumer loads the packaged core and its server entry point
- **THEN** the core entry provides the markup completion name predicate for complete names, initial characters and continuations
- **AND** the runtime server entry still exports only the connection factory and synchronization error

#### Scenario: An installed implementation is replaced by a link out of its package

- **WHEN** a regular JavaScript implementation becomes a link to the current editor document
- **THEN** the host withdraws the untrusted alias from completion, hover and navigation while preserving the property diagnostics
- **AND** restoring the original output restores the alias without reopening the consumer
