## Why

An alphabetical list mixes every DOM event with component events. A documented event can be present yet hidden far below the initial suggestions.

[Issue #8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8)

## What Changes

Prioritize unassigned binding names by origin for events, properties, attributes and boolean attributes. Preserve the existing set of candidates, documentation and edit ranges. Expose ordering to the editor through completion sort keys.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`
- `lit-template-analysis`
- `vscode-lit-analysis`

## Impact

Analyzer core owns binding origin and deterministic ordering. VS Code maps the order to sortText. No CLI, discovery scope or registration policy changes.
