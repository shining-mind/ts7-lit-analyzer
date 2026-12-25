# Proposal

## Why

[Issue #131](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/131) addresses BD-9 in [#91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91). Independent checks in analysis, rendering and command dispatch could report different results for the same files as CLI presentation evolves.

## What Changes

- Give each completed file prefix one outcome with totals, all applicable failure reasons and a policy status.
- Use that outcome for early termination, logging, every report format and successful publication. Preserve operational failure precedence.
- Verify identical results across full and early runs of the same prefix before changing presentation in #106.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-diagnostics` gains an explicit consistency requirement across consumers of the completed prefix.

## Impact

Only CLI internals and their test callers change. Keep the executable interface, package exports, core results, selection, report layout and performance methodology stable.
