# Native-preview API in a VS Code Extension Development Host

13 December 2026 · [#25](https://github.com/shining-mind/ts7-lit-analyzer/issues/25) · base `c835636` · macOS arm64 · Node 26.12.1 · pnpm 12.14.0

## Reproduce the compatibility probe

Obtain the darwin-arm64 VSIX of [TypeScriptTeam.native-preview](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview) version 1.0.2. The tested artifact came from VS Code's local Marketplace cache. SHA-256 is `5c109385db6235fea538c303168266ae54036d839dfd5571c9f59daaea8ccde1`. Other platform archives require a separate verified digest. From the repository root, set `NATIVE_PREVIEW_VSIX` to the absolute archive path.

```sh
pnpm install --frozen-lockfile
pnpm --dir tests/fixtures/legacy install --frozen-lockfile
pnpm --filter ts7-lit-extension probe:native-preview
```

The [launcher](../../packages/vscode-extension/fixtures/native-preview/run.mjs) verifies the archive before installation, uses the pinned VS Code 1.140.0 test download and creates temporary extension, profile and fixture directories. Its user settings enable `js/ts.experimental.useTsgo` and point `js/ts.tsdk.path` at the repository's TypeScript package directory. The regular user profile is untouched. The test driver runs independently of the product extension and its existing spawned coordinator.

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

The driver calls the router and registry directly. Production scheduling and automatic reassociation of already tracked tabs are part of the next stage.
