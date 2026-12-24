## Why

[#38](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/38) needs reproducible evidence for changes to the complete products. The single runner can exercise the CLI and editor, but the paired runner only supports core and parser trials. They also read live fixture files while comparing revisions.

## What Changes

- Give single and paired commands one set of workloads and correctness checks. Share product actions with E2E outside the test runner.
- Compare isolated product builds against one frozen workload. Support commits, local work and an explicit capture of the pre-edit state.
- Select workloads by name or by changed files and show why each ran or was omitted.
- Report samples, independent counters and failures in terminal and JSON output. Require repeatable evidence for relative verdicts. Reviewers decide whether to accept a slowdown.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `package-testing` gains requirements for common workloads, comparable builds, selection and local performance reports.

## Impact

Changes the TypeScript harness, workspace commands and guidance. Extends [the reference workspace](../share-test-projects/proposal.md). Keeps the optional historical workflow explicit. CI and approvals belong to #95. Fixing product regressions such as #119 stays outside the harness migration.
