## Why

[Issue #26](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/26) needs reproducible evidence for the eight [#2](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/2) scenarios. The local benchmarks describe core calls. A single selected file can still involve a large configured project, and the interactive path also includes scheduling and synchronization.

## What Changes

- Exercise each registration form and project references in the actual CLI and VS Code.
- Reproduce the metadata type boundary and record cancellation and API limitations.
- Extend the local performance runner with opt-in CLI and editor scenarios, attributed measurements and reproducible comparisons.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `package-testing`: cross-host acceptance coverage and local performance evidence.

## Impact

Root tests, VS Code test drivers and local instructions only. Keep host runtime contracts, default logging, package boundaries and the default nine scenarios intact. Publish measurements and preliminary budgets in #26. CLI batching belongs to #49.
