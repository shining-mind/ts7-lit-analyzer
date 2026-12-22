# Proposal

## Why

[Issue #61](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/61) describes repeated Output entries that hide changes in analysis coverage. An importer and the code `unresolved-module` alone cannot distinguish two missing imports in the same file.

## What Changes

- Summarize discovery and template coverage by project, source and issue code. Report the first gap, meaningful changes and recovery once.
- Show available files, ranges and unresolved module specifiers in separate verbose and debug details. Keep performance events free of specifiers.
- Compare only accepted publications. Discard history when a project leaves residency or the server restarts.
- Preserve Problems, all underlying issues, CLI output and the existing logging levels.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration` gains project-local coverage reporting across accepted runs, logging changes and lifecycle events.
- `ts7-component-discovery` exposes the unresolved module specifier as structured issue evidence in eager and lazy results.

## Impact

Discovery already knows the specifier. Its shared issue type gains an optional field that the core registry passes through. The VS Code host owns grouping and output policy. Existing `vscode-lit-analysis` requirements for Problems and separate coverage reporting continue to apply. No new dependencies, settings or resolution rules are needed. This change can be developed independently of [#60](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/60).
