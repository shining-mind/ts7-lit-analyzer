# Proposal

## Why

In [#72](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/72), closing B while A remains open can make Output announce that a missing import was repaired. The last two lists of issues alone cannot tell whether discovery still checked B.

## What Changes

- Keep Output quiet when a group disappears because its files leave observation. Report changed nonzero counts and reserve `recovered: true` for gaps that cleared under observation.
- Carry the actual import coverage of the committed server discovery graph through the registry. Use the accepted template results to determine which consumers received template checks.
- Keep discovery and template histories separate when A still imports a closed B. Preserve full project acceptance, log privacy and independent removal of closed-file diagnostics.
- Verify close, reopen, repair, eviction and restart in a real Extension Development Host.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` — identify the modules checked for unresolved imports on a supplied program.
- `component-registry` — expose that evidence with the corresponding committed view.
- `editor-host-orchestration` — classify coverage changes by the checks that still cover each group.

## Impact

The change touches discovery, the core registry, the VS Code host, regression tests and the extension's Output documentation. Module resolution, project membership, lazy collection policy, diagnostic rules, CLI behavior and logging settings stay unchanged. No new dependency is required.
