# Native-preview API in a VS Code Extension Development Host

13 December 2026 · [#25](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/25) · base `c835636` · macOS arm64 · Node 26.12.1 · pnpm 12.14.0

## Reproduce the compatibility probe

Obtain the darwin-arm64 VSIX of [TypeScriptTeam.native-preview](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview) version 1.0.2. The tested artifact came from VS Code's local Marketplace cache. SHA-256 is `5c109385db6235fea538c303168266ae54036d839dfd5571c9f59daaea8ccde1`. Other platform archives require a separate verified digest. From the repository root, set `NATIVE_PREVIEW_VSIX` to the absolute archive path.

```sh
pnpm install --frozen-lockfile
pnpm --dir tests/fixtures/legacy install --frozen-lockfile
pnpm --filter ts7-lit-extension probe:native-preview
```

The [launcher](../../packages/vscode-extension/fixtures/native-preview/run.mjs) verifies the archive before installation, uses the pinned VS Code 1.140.0 test download and creates temporary extension, profile and fixture directories. Its user settings enable `js/ts.experimental.useTsgo` and point `js/ts.tsdk.path` at the repository's TypeScript package directory. The regular user profile is untouched. The test driver runs independently of the product extension.

## Observations

In a separate profile with no SDK override, the extension selected its bundled TypeScript 7.0.2 and the connection manager reported the required 7.1.0-beta minimum. The [probe](../../packages/vscode-extension/fixtures/native-preview/probe.mjs) observed TypeScript 7.1.0-beta through `onLanguageServerInitialized`, checked the actual package path and client version, and connected via `initializeAPIConnection` and async `API.fromLSPConnection`. For each check it acquired a canonical snapshot and the configured default project for `app.ts`. It waited for both sources to match the editor before checking the assignment.

| Step                                        | Type of `counter.count` in unchanged consumer | Can assign `'bad'`? |
| ------------------------------------------- | --------------------------------------------- | ------------------- |
| Open both documents                         | number                                        | No                  |
| Edit only the class field in memory         | string                                        | Yes                 |
| Restart the TypeScript server and reconnect | string                                        | Yes                 |

In the beta profile a separate control connection reads the TypeScript assignment directly. The new core connection independently analyzes the Lit binding and checks hover. The initial result had one type error and a number hover. The unsaved edit removed that error and changed the hover to string. Both results persisted across restart. The driver opens two sessions on one pipe, closes one and verifies that the other can still analyze the consumer. It leaves the surviving project open during restart, then checks that its view was invalidated and the new connection rejects the old association.

The second initialization selected the same beta and supplied a fresh connection. The component remained dirty with `number` on disk throughout. The run exited successfully. This confirms the combination and cross-document server behavior for this fixture. It does not establish support for arbitrary SDKs, cancellation during a disconnect, editor provider delivery or installation of the product VSIX.

## Project access and routing

The [extension connection manager](../../packages/vscode-extension/src/host/native-connection.ts) selects the open consumer on every attempt and requires a successful default-project lookup before reporting readiness. The [core tests](../../packages/analyzer-core/test/server.test.ts) verify independent connection creation, project identity validation and snapshot release. [Host tests](../../packages/vscode-extension/src/test/native-connection.test.ts) cover failed attempts, late project lookup and client disposal.

The same beta run opens a temporary two-folder workspace. The probe checks the following using the real server and the extension's native router.

- Both folders have a root `tsconfig.json`. Their workspace URIs and association keys are distinct. Both projects list `shared.ts`, and the router's selection agrees with an independent default-project read.
- The second project references the first folder's `lib` project. Its consumer sees `x-reference`, while the component file itself routes to the library configuration.
- With one resident slot, the host association registry switches from the first consumer to the second and back. Both evicted views become unavailable and the recreated session reports the original binding error.
- Adding `loose.ts` to the first configuration changes its inferred association to the configured project on the same connection. The old association is rejected when opening a project.

The probe calls the router and registry directly.

## Development extension verification

Updated 14 December 2026.

From the same checkout and shell with `NATIVE_PREVIEW_VSIX` set as above, run `pnpm --filter ts7-lit-extension test:providers`. The [provider driver](../../packages/vscode-extension/fixtures/native-preview/providers.mjs) launches the product from its development directory. The [fixture](../../packages/vscode-extension/fixtures/native-preview/provider-fixture.mjs) creates the configured project. The driver checks the expected diagnostic directly.

Verified on the PR 2 branch based on `6f21ce5` with VS Code 1.140.0, Native Preview 1.0.2 and TypeScript 7.1.0-beta. The selected SDK package path and version matched before and after restart.

- The CLI and Problems agreed on one `no-incompatible-type-binding` error on `count` at zero-based (5, 3)–(5, 8), including the file, severity and message.
- The BOM and CRLF fixture with an astral character reported exactly three errors on `count`, `active` and `bad`. Completion replaced `co`, preserved the dot and excluded the already bound property. Hover showed the inherited type and documentation. Definition targeted the unopened base file.
- The consumer and component had distinct project keys and an explicit TypeScript project reference. With `onType`, changing only the unsaved component from number to string moved the error from the string to the numeric binding in the unchanged consumer. Hover followed the new type. A restart during analysis with a requested hover produced a fresh project association and restored the current result. Reverting restored the old type.
- With `onSave`, typing removed stale findings and withheld hover. Saving published the new result. Closing tabs removed the extension's findings.

One repeated restart exposed a pending hover after the old server had shut down. The new server had initialized, but the extension was waiting for the old connection to drain. The extension now starts the replacement independently, releases cancelled provider calls and closes the disconnected API client to reject pending reads. A healthy connection still drains before closing. Regression tests cover the interrupted read and delayed cleanup. The launcher also compares the temporary user settings before and after the provider run.

The [race scenarios](../../packages/vscode-extension/src/test/provider-races.ts) run in `test:providers`. They use the registered hover provider and live connection exposed only under `ExtensionMode.Test`. The driver holds back the delivery of real results to make each ordering reproducible.

- The first consumer lease after a component edit uses a genuine earlier snapshot. The consumer text still matches. The test verifies disposal of that lease and absence of stale findings before allowing the retry to read the updated program.
- An explicit VS Code cancellation token cancels a hover after the checker has computed the answer. A separate command receives a delayed response after a component change. Neither returns the old property.
- The driver closes the extension's API connection with a project and hover pending, then verifies a new project key and correct results without another SDK initialization. It repeats the scenario with an actual server restart. Both pending hover responses are inspected.

After moving the comparison to [root tests](../../tests/cli-vscode-parity.test.ts), `pnpm build && pnpm test:parity` verified the same file, UTF-16 range, severity, rule and message with the CLI binary and a real Problems report. The integration test owns the temporary project and runs the CLI after the development host exits. `pnpm test:e2e` includes this run alongside the orchestration tests and compatibility probe.

## Installed VSIX verification

Updated 14 December 2026 on `feat/vscode-vsix-25` based on `636babc`, with the same pinned VS Code, Native Preview and SDK. Set `NATIVE_PREVIEW_VSIX` as above and run from the repository root.

```sh
pnpm --filter ts7-lit-extension... build
pnpm --filter ts7-lit-extension package:vsix
pnpm --filter ts7-lit-extension test:installed
```

`vsce` packages the extension directly using the [release file list](../../packages/vscode-extension/.vscodeignore). The [archive tests](../../packages/vscode-extension/test/packaging/vsix.test.ts) verify the extracted entry, dependency declaration and notices. The package manifest retains its workspace dependency metadata. The installed extension resolves all analyzer code from the bundle. The [installer](../../packages/vscode-extension/test/packaging/installed.ts) copies the Lit fixture and SDK under separate temporary roots and clears Node resolution overrides for the host. The SDK supplies the native executable for Native Preview. It is outside both the fixture and product.

The [independent driver](../../packages/vscode-extension/test/packaging/installed-driver.ts) verified that both extensions came from the temporary extensions directory and that the running SDK used the copied 7.1.0-beta package. The driver checked the expected error on `count` at zero-based 5:3–5:8 directly in Problems. Hover returned `count: number`, definition opened the component, an unsaved correction cleared the diagnostic and completion replaced `co`. The development suite retains the cross-document, cancellation and restart checks. This run establishes compatibility only for the tested macOS arm64 combination.

## Canonical response bases

The [snapshot probe](../../packages/vscode-extension/fixtures/native-preview/canonical.mjs) on VS Code 1.140.0, Native Preview 1.0.2 and SDK 7.1.0-beta compared independent reads with `getCurrentLanguageServerSnapshot(undefined, liveBase)` on the same connection. Run `pnpm --filter ts7-lit-extension probe:native-preview` with the pinned archive. The test only reads the client's fetched-source count and releases each lease.

The importer, its unopened dependency, project membership and resolved target agreed across a no-op, a buffer edit, an unopened dependency update and a removed import. The independent reads fetched two source files before removal and one after. With the earlier lease alive, the no-op fetched none, each change fetched one and removal fetched only the importer. Disposing the base left the successor readable. These are source transfers, independent of the number of batched RPCs.

A disk write alone did not reliably reach the canonical project in this fixture, even after another consumer edit. The test overwrites the dependency with a VS Code workspace file operation, saves a project option through the editor to force a reload and waits until an independent read sees the saved dependency. This checks an update visible to TS7. It does not establish a file watcher guarantee. A response base is a transport optimization and supplies no public changed-file list.
