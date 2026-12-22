## Why

Adding unreadable or unfamiliar JavaScript currently hides an independently declared public binding. Imported bases can also be missed when only their subclass is imported.

[Issue #87](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/87)

## What Changes

Resolve public base imports using the consumer graph. Accept applicable explicit field mappings independently from JS readability. Preserve verified renames, explicit negatives, local access limits and unknown conversion behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`
- `component-registry`
- `editor-host-orchestration`
- `package-testing`
- `lit-template-analysis`
- `cli-diagnostics`
- `vscode-lit-analysis`
- `lit-binding-rules`

## Impact

TS7 component discovery owns installed artifact matching. Registry, core, CLI and VS Code consume the same declaration-backed facts.
