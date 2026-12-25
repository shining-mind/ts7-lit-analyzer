# Proposal

## Why

[Issue #106](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/106) describes repeated paths and hundreds of coverage entries obscuring actionable diagnostics. The renderer also reads sources whose only findings are hidden.

## What Changes

- **BREAKING** for consumers parsing default `code` output. Group errors before warnings, print one short file heading per severity and summarize coverage by default. Keep complete details available with `--show-incomplete`.
- Report all problems, affected files, checked files and severity totals even under `--quiet`. Preserve the policy outcome from #131.
- Read source text only for visible ranges. Preserve list and Markdown layouts and their detailed coverage by default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-diagnostics` defines grouped code reports, coverage visibility and formatting reads while retaining all existing analysis and exit guarantees.

## Impact

The CLI option parser, help, renderer, guides, package tests and offline installed consumer change. Scripts requiring stable single-line diagnostic entries can use `--format list`. Core results, settings, VS Code, package exports and measurement drivers stay unchanged.
