# Proposal

## Why

[Issue #34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34) showed that independent TS7 requests can share transport work. The original prototype covered only members and parameters. The project still waits sequentially across files, exports, registrations and classes.

## What Changes

- Target a tenfold reduction in elapsed time for discovery. Measure the complete operation, individual stages and transport requests separately.
- Extend bounded checker batching to independent work across the discovery pipeline. Avoid repeated traversal and redundant work within a snapshot. Reuse neutral registration evidence for verified tag-only updates.
- Preserve ordered public output, inherited evidence, lazy selection and checked semantic references.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` adds bounded, ordered scheduling of independent operations and failure draining.

## Impact

The discovery engine and its tests change. The registry, template analysis, editor and CLI retain their contracts. Keep the existing TS7 runtime, ownership boundaries and public APIs.
