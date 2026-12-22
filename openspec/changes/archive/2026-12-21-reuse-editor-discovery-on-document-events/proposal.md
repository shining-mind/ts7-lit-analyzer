## Why

[Issue #89](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/89) reduced indexing while typing. The editor still verifies every import and source, then scans the framework metadata of the whole project to enrich the component containing the edit. The cost grows with dependencies that have already been analyzed.

## What Changes

- Give the editor an incremental refresh for a known document change under continuous observation. Validate the actual change on the new canonical program and keep authoritative full reconciliation for uncertain inputs.
- Keep unchanged graph edges, framework data and enriched dependency records. Update the edited file's spans and check its current templates without running rules on unrelated open files.
- Deliver tag and binding names after current canonical preparation, independently of the rule pass. Keep all diagnostics, coverage, hover, navigation and value completion behind the existing publication barrier.
- Keep automatic binding suggestions available when typing a plain attribute after indentation or when a binding prefix outpaces a delimiter request.
- Retain CLI semantics, standalone overlays and independent server callers. Measure editing and deletion against legacy using correct results and enforce repeatable latency and work budgets.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration`
- `lit-template-analysis`
- `ts7-component-discovery`
- `vscode-lit-analysis`
- `package-testing`

## Impact

The VS Code coordinator owns event history. The analyzer server conveys scoped evidence to discovery, which owns eligibility, relocation and fresh checker services. Existing users without observation history continue to reconcile supplied programs normally. No new setting, process or dependency is required.
