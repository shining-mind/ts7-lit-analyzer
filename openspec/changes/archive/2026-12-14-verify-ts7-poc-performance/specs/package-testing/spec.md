## ADDED Requirements

### Requirement: Reproducible registration and reference evidence

The root parity suite SHALL verify saved bindings without a manifest across both hosts. It SHALL distinguish logical cancellation from native cancellation.

#### Scenario: Independent registration forms

- **WHEN** a numeric count property is registered only by a Lit decorator, a direct global definition or an HTMLElementTagNameMap entry
- **THEN** each case has a distinct tag and reports the same single invalid binding in the real CLI and Problems with a valid numeric control
- **AND** matching file, UTF-16 range, severity, rule and message are checked against expectations

#### Scenario: Referenced source changes

- **WHEN** an app consumes a component from a referenced project
- **THEN** both hosts verify the saved binding and the editor observes the unsaved type change and revert
- **AND** cancelled and stale work cannot publish an obsolete result and subsequent queries succeed

### Requirement: Reproducible local host measurements

The local runner SHALL offer opt-in CLI and VS Code scenarios that validate results and measure user-visible work separately from instrumented observations. Reports SHALL distinguish workload, process ownership and unsupported metrics.

#### Scenario: Same CLI selection with different project scope

- **WHEN** the same file is selected in minimal and full legacy configurations
- **THEN** report fresh process time through exit and check the same expected diagnostic and status with each configuration
- **AND** report instrumented work separately for each configuration

#### Scenario: Real editor latency

- **WHEN** the pinned editor benchmark runs in isolated profiles
- **THEN** distinguish startup, first correct Problems, warm hover, definition, completion and edit to fresh results
- **AND** reject missing prerequisites or incorrect responses

#### Scenario: Comparable evidence

- **WHEN** a benchmark finishes
- **THEN** expose raw samples, environment, medians, MAD and repeated-operation p95 in machine-readable output
- **AND** report measured memory, request and payload counters with scope and label unavailable observations explicitly
- **AND** never attribute shared process memory to one project or whole-session counters to individual commands
