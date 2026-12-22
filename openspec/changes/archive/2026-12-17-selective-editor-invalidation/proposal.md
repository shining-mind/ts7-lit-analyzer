# Proposal

## Why

[Issue #71](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/71) tracks two ways the extension loses freshness. Typing in one project can withdraw valid Problems and hover in another, while an edit to a dependency without a tab can leave a consumer showing an obsolete type.

## What Changes

- Reconcile all tracked inputs against every resident project, preserving accepted results and pending work where the change is provably independent. Invalidate conservatively when evidence is incomplete.
- Apply `onType` scheduling and `onSave` deferral to the affected consumers. Keep independent providers available and reject late results without disturbing newer publications.
- Observe contributing files on disk, including declarations, and verify that Native Preview has caught up before refreshing an unchanged consumer. Keep background models out of template analysis.
- Exercise independent and referenced projects in the real Extension Development Host, including configuration changes, eviction, reversions and per-project work counts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration` scopes invalidation, scheduling, acceptance and external change handling to affected residents.
- `component-registry` supplies host-neutral evidence about inputs to the committed server program and validates external changes during refresh.
- `vscode-lit-analysis` defines visible diagnostic and property feature continuity and recovery for unchanged consumers.

## Impact

The extension owns event handling and routing. The core server entry point supplies evidence from the canonical program and uses [#70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70) for synchronized successors. No new setting, analyzer rule, CLI behavior or server process is required. Production use of the [#49](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/49) batch API and warm multi-file provider caching remain in [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8).
