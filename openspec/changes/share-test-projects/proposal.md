## Why

[#38](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/38) needs reproducible projects after the [runner migration](../migrate-tests-to-vitest/proposal.md). Generated application strings, hidden historical dependencies and different workloads make it difficult to inspect and reproduce a saved edit across products.

## What Changes

- Place isolated tests beside the code they exercise and preserve native checks and suite ownership.
- Apply one fixture policy to every package. Packages own their tests, launchers and host-specific helpers. All persistent test projects live at workspace scope.
- Retire `packages/vscode-extension/fixtures/` by creating the multi-root workspace on demand and moving executable scenarios to their owners. Preserve standalone extension checks, real host coverage, installed VSIX checks and workspace comparisons.
- Keep each primary regression in a focused unit or integration test. Create temporary project and package layouts through shared helpers.
- Keep one required project under `tests/fixtures/`. Use the checked-in Lit and Material Web reference workspace for current examples. The only other project is the optional historical baseline. Removing its whole directory before installation must leave all current workflows intact.
- Open the same source in the editor and a local preview. Exercise saved edits in isolated copies through the CLI, real editor and performance runner.
- **BREAKING** for the local prototype — retire named size profiles. Keep offline copying and explicit graph expansion for dedicated scalability checks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `package-testing` gains requirements for package ownership, disposable editor workspaces, suite placement, historical isolation, a runnable reference project and shared saved-edit scenarios.

## Impact

Package tests, shared helpers, frozen fixture setup, editor launchers, benchmark inputs and local guides change. Preserve production APIs, historical inputs and installed-product checks. Product fixes, general benchmark classification and CI remain separate.
