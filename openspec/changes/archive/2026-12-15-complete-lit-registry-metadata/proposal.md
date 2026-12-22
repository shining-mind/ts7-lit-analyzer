# Proposal

## Why

[Issue #4](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/4) still needs accurate attribute names and conversion metadata for Lit components. Today a default attribute for `readOnly` retains the property spelling, and discovery drops the options that explain how a component converts attributes.

## What Changes

- Apply Lit's lowercase default to reactive attribute names in source and dependencies. Keep property casing, explicit aliases, reflection and disabled attributes intact.
- Carry source-backed option evidence through discovery and the registry without executing converters or changing checker types.
- Prove literal-union assignability for TypeScript and JavaScript-only packages. Verify current completion and hover when another project file registers the component.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` — collect effective attribute mappings and conversion options with provenance.
- `component-registry` — expose neutral member option evidence alongside exact lookups and checker references.
- `vscode-lit-analysis` — provide property features for known components without a local registration import.

## Impact

The discovery record gains optional serializable evidence. Consumers relying on the incorrect mixed-case default must use the Lit attribute name or query the original property. The core continues to adopt the engine contracts. The existing VS Code providers need real-host regression coverage. No new dependency, manifest, project selection mode or ordinary attribute binding rule is required. [#2](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/2) is complete. This work is independent of [#3](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/3) and preserves project-wide discovery for [#54](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/54).
