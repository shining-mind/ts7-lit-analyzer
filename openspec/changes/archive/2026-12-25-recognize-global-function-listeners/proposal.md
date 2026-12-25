# Proposal

## Why

[Issue #116](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/116) reports a false error for a listener declared as TypeScript's global `Function`. The current signature check misses a common callback annotation accepted by the pinned legacy analyzer.

## What Changes

- Recognize the global `Function` type and aliases resolving to that type in event expressions and on a listener object's `handleEvent` member.
- Preserve errors for non-callable alternatives, incomplete evidence for unavailable types and the separation between callability and event payload inference.
- Verify saved and unsaved results on a shared example and document the comparison for [#11](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/11).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-binding-rules` defines the broad callback accepted by the listener rule.
- `lit-template-analysis` defines the checker evidence used for the listener itself and its method.

## Impact

Analyzer-core changes one callability decision. The CLI and editor consume the same diagnostics and coverage through existing APIs. No new settings, dependencies, discovery responsibilities or payload checks.
