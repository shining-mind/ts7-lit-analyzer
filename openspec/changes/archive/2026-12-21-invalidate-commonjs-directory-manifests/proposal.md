## Why

An unchanged CommonJS directory import can continue to point to index.js after an unsaved package.json redirects the directory to another module.

[Issue #28](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/28)

## What Changes

Include possible directory manifests in relative CommonJS resolution inputs and invalidate dependent evidence on manifest creation, replacement and removal.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`

## Impact

The discovery graph owns import resolution and reuse. This change targets existing supported require and import-equals edges. It does not enable ESM directory imports or change checker selection.
