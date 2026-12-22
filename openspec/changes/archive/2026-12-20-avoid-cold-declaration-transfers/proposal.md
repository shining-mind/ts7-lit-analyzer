## Why

Indexing a single consumer can repeatedly transfer and decode large third-party declaration trees that add neither registration evidence nor imports. The graph and checker must still cover every configured root.

[Issue #54](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/54)

## What Changes

Avoid client AST transfers for provably inert declaration modules in lazy configured discovery. Retain all edges, configured sources and checker inputs, and fall back to normal discovery whenever the proof is unavailable.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`
- `package-testing`

## Impact

The discovery session owns program input preparation, graph expansion and metadata collection. VS Code retains its canonical Native Preview program. This optimization targets the configured lazy client used by CLI.
