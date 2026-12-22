## Why

The shared supplemental artifact limit excludes the published Material Web manifest from [issue #83](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/83). Accepting that manifest lets the study measure a real CEM read and provides coverage for ordinary packages with extensive documentation.

## What Changes

- Read configured and package-advertised local CEMs independently of the supplemental implementation byte budgets.
- Bound manifest input to 32 MiB per file and 128 MiB per read context.
- Preserve package containment, host access checks, evidence precedence and invalidation for large manifests.
- Re-run the discovery and editor workloads against the published Material Web fixture.

## Capabilities

### Modified Capabilities

- `ts7-component-discovery` defines how CEM reads participate in supplemental resource accounting.

## Impact

The discovery artifact reader and manifest adapter own the change. CLI and VS Code use discovery through the existing registry interfaces. Their rule and program policies stay in force.
