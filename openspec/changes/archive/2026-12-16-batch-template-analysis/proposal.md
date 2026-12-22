# Proposal

## Why

[Issue #49](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/49) tracks repeated template work across files in one project. The CLI checks files sequentially, and the editor can check A, B and C twice when D enriches the registry after their first checks.

## What Changes

- Add an ordered multi-file operation to the core template session used by spawned and server-backed projects. Preserve the single-file API.
- Prepare selected consumers in bounded groups, enrich their combined component requirements before checking bindings, and publish one consistent set of results.
- Adopt the operation in the CLI with the existing selection, output and exit behavior.
- Verify one rule pass per consumer against Native Preview in a real Extension Development Host. Compare sequential and batched work, latency and memory for both hosts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-template-analysis` defines input admission, bounded preparation, one final generation, cancellation and publication for multiple files.
- `cli-diagnostics` requires one project batch for the selected files and preserves per-file reporting on success and invocation-wide failure handling.

## Impact

The change affects the public template session, CLI adapter, test doubles, integration fixtures and local performance drivers. No new runtime dependency, CLI option or editor setting is required. Rule decisions and project ownership stay unchanged.

[Issue #70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70) owns reuse across server snapshots. This change batches work within one snapshot. The editor driver exercises the public core API directly. [Issue #8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8) owns production editor adoption after integration with the refreshed project lifecycle.
