# Proposal

## Why

[Issue #117](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/117) reports a false converter warning for writable Lit properties containing mutable or readonly tuples. Strict mode turns this into a migration blocker for the [alpha parity check](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/11).

## What Changes

- Accept tuple types alongside ordinary arrays for the built-in `Array` converter in `no-incompatible-property-type`.
- Retain genuine mismatches, severity and source ranges. Check individual binding values against the declared property type as before.
- Cover the reported panel in the shared reference project and record the scoped legacy comparison.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-binding-rules` extends source-local converter compatibility to tuples.

## Impact

Only analyzer-core changes its decision. CLI and VS Code consume the same finding through existing contracts. No changes to discovery, APIs, settings, dependencies or how TypeScript checks writes.
