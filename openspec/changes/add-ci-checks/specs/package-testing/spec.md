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
