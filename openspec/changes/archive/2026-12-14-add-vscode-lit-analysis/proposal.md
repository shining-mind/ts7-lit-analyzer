## Why

[Issue #25](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/25) brings the Lit checks from [#24](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/24) into VS Code. The current extension schedules spawned registry sessions but exposes no binding diagnostics or property providers, and its VSIX omits runtime dependencies. The [direct LSP experiment](../../../docs/research/2026-11-13-typescript-7-api.md#native-lsp-pipe-integration) leaves editor synchronization and reconnection unverified.

## What Changes

- Verify an exact VS Code, native-preview and TypeScript 7.1.0-beta combination in an isolated Extension Development Host before relying on its API. Record a reproducible blocker if the combination fails.
- Check the active TypeScript SDK on every initialization, including restarts. Require at least `7.1.0-beta` and a compatible API. Explain how to select a suitable SDK without changing user settings.
- **BREAKING** Replace the production extension’s spawned, path-based routing with a required native-preview connection. Use the server’s default project and synchronized program. Report unavailability explicitly without silently starting a separate checker.
- Publish shared diagnostics and provide property completion, hover and go-to-definition for eligible open Lit templates. Reject obsolete responses across edits, cancellations, eviction and server restarts.
- Bundle the extension and its JavaScript dependencies with Rolldown, declare the external server extension and verify the installed VSIX outside the checkout.

## Capabilities

### New Capabilities

- `vscode-lit-analysis`: User-visible diagnostics and property features backed by shared core results.

### Modified Capabilities

- `editor-host-orchestration`: Native connection lifecycle, default-project routing, synchronization and recovery within existing host policies.
- `component-registry`: Core-owned pipe client with independently disposable project sessions and consistent snapshot publication.
- `ts7-component-discovery`: Embedded collection against an owner-supplied language-server program without mutating editor state.
- `package-testing`: Reproducible native-preview integration, root-level CLI and editor parity, and isolated installed-VSIX execution.

## Impact

Changes touch `vscode-extension`, `analyzer-core`, the embedded discovery boundary and local test and packaging scripts. The CLI keeps its spawned provider. Standalone discovery, Lit rules, editor trigger defaults and the public package roots retain their contracts. Full editor parity, new diagnostics, CSS, highlighting, fixes and multi-file CLI optimization are outside this change.
