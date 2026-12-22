# Proposal

## Why

A compiled component with a mixin can lose all its confirmed attributes, including those from an abstract base. In the editor, optional literal aliases, fast slot input and long descriptions make even available information hard to use.

## What Changes

- Associate a uniquely declared base with its bundled implementation through a checked re-export, including direct anonymous class initializers and supported static initialization.
- Expand complete, bounded string aliases in hover for optional members. Let descriptions wrap, and identify component events in the suggestion list by the receiving tag and available type.
- Continue automatic value requests when typing overtakes the delimiter, including a direct child assigning a named slot. Safely finish a lone opening quote before a separate line of attributes.
- Cover the reported shapes in public fixtures, independent of any private package.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` verifies installed class ownership across the two supported export routes.
- `lit-template-analysis` preserves receiver provenance for events and displays bounded optional aliases.
- `vscode-lit-analysis` handles value input and presentation of event and hover details.
- `package-testing` exercises packaged inputs and automatic behavior across the engine and editor.

## Impact

This follows [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8), [#87](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/87) and [#89](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/89). The consumer checker remains authoritative in both hosts. No new dependency, source project, public configuration or plugin execution is needed.
