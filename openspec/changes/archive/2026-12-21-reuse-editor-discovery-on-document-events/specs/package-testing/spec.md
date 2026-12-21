## ADDED Requirements

### Requirement: Event-driven editor performance controls

The repository SHALL exercise a realistic edited component and verify work counts separately from uninstrumented timings. The performance check SHALL fail on a cascade of unchanged dependency work even if the final objects are reused.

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
- **THEN** it checks the delivered item and replacement range and fails if a documented median or tail latency budget is exceeded, a result is missing or a work counter is absent or out of bounds
- **AND** time to a current completion is independent of the later verification of current diagnostics
- **AND** a warm repeated command and a deletion burst have their own budgets, separate from a cold session

#### Scenario: Another keystroke follows the response

- **WHEN** the benchmark sends the next edit immediately after the previous valid answer, without waiting for rule completion, and then erases a binding name in a burst
- **THEN** the benchmark tracks the entire sequence including cancelled work, validates the final diagnostic state and bounds the latency of each edit and of the final response from the last submitted edit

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
- **AND** a missing handoff, incorrect name, incorrect replacement, extra project discovery or a missed latency budget fails the typing check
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
