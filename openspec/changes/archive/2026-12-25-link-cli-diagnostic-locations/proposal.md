# Proposal

## Why

In the grouped report from [#106](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/106), a wrapped or abbreviated heading can prevent VS Code from resolving a location. The severity of a finding can also scroll out of sight with its section heading.

## What Changes

- Link the start of each visible range to its source in the VS Code terminal.
- Show a severity label on each row and color its source markers to match.
- Highlight the summary using the same severity colors and distinguish clean runs.
- Keep the full range, marked excerpt and distinct coverage section.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-diagnostics` gains navigation and styling for grouped code reports.

## Impact

Only the CLI renderer, its tests and documentation change. Analysis, exit status, list and Markdown output stay the same.
