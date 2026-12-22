## Why

Compiler-emitted declaration maps can mark only the start and end of an entire JSDoc comment. Requiring a dedicated segment for an event inside that block leaves F12 in the declaration even when the exact original block is available.

[Issue #62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62)

## What Changes

Support exact block mappings for named JSDoc when the name has no segment. Keep exact name navigation and fallback semantics. Verify real compiler output without injecting synthetic map segments into the package fixture.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vscode-lit-analysis`
- `package-testing`

## Impact

VS Code handles map decoding and local files. The existing analyzer server syntax verifier checks identity on the emitted and original declarations.
