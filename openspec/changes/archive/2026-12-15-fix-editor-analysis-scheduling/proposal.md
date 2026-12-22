# Proposal

## Why

[Issue #69](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/69) reproduces a missed maximum wait when another edit arrives after the deadline but before the analysis queue becomes available. Changing a timer setting also clears valid editor results and reopens projects even when no source changed.

## What Changes

- Keep one due analysis per project and apply the latest inputs when the queue reaches it, including edits received after the deadline.
- Preserve current results and existing deadlines when only `debounceMs` or `maxWaitMs` changes. Use the new values when arming subsequent timers.
- Specify when a current provider request can bring pending analysis forward and how cancellation, save, close and a switch to `onSave` affect that work.
- Exercise the race with a controlled clock and the real Extension Development Host.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration` gains explicit scheduling guarantees for queued edits, live timer settings and interactive requests.

## Impact

The VS Code scheduler, coordinator, project lifecycle tests and settings documentation are affected. Keep the existing shared queue, configuration defaults, publication checks and provider APIs. Cross-project concurrency belongs to [#73](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/73). Discovery reuse and multi-file template analysis remain independent.
