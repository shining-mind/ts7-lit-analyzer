# Proposal

## Why

[Issue #62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62) still sends Go to Definition to a dependency's emitted declaration even when the library ships a declaration map and the original source is available locally. [Metadata recovery](../archive/2026-12-17-recover-declaration-metadata/proposal.md) established which installed facts the consumer can use. Navigation can now follow the actual declaration to its authoring location.

## What Changes

- Follow a declaration's `sourceMappingURL` on demand for supported Lit HTML definitions. Keep the current template selection and select the verified name within its complete source declaration or documented target.
- Validate each link independently, including inherited members, re-exports, aliases and multiple documentation targets. Preserve each original declaration link whenever mapping cannot establish a reliable location.
- Handle local relative and absolute source roots, linked dependencies, source edits, map replacement, cancellation and rebuilds. Keep navigation reads local and bounded.
- Verify the behavior in the development host and installed extension. Check that CLI and editor analysis stay consistent on built, stale and declaration-only packages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vscode-lit-analysis` — precise mapped definitions and per-target fallback.
- `component-registry` — isolated syntax verification through the existing server connection while preserving canonical declaration evidence.
- `editor-host-orchestration` — navigation input validity, lifetime, bounded reads and cancellation.
- `package-testing` — built dependency fixtures, consumer isolation, host and VSIX verification.

## Impact

The VS Code definition provider gains an optional local mapping step. The core server supplies syntax evidence without adding a source file to the consumer program or opening a dependency project. Any new map decoder must be bundled and attributed. Discovery, type checking, HTML binding policy, CLI selection and CSS features stay outside this change.
