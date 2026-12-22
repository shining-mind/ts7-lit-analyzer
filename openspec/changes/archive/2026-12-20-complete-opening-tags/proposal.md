## Why

A bare opening delimiter followed by whitespace leaves the scanner in an ambiguous state. A fast edit can supersede the only automatic completion request before the user sees any results.

[Issue #90](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/90)

## What Changes

Provide an empty replacement span in certain opening-tag contexts and keep suggestions usable when the prefix grows during a pending request. Test native and indexed custom tags in core and a real editor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-template-analysis`
- `vscode-lit-analysis`

## Impact

The template scanner and mapped markup position in analyzer-core establish context. The VS Code provider owns triggering, request cancellation and editor lifetime.
