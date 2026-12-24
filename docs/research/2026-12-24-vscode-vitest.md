# Which extension tests need VS Code?

**Result for [#38](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/38).** Vitest executed all **188 existing Mocha cases** directly from 13 TypeScript files inside a real Extension Development Host. In a separate split run, **153 passed in Node** with a limited VS Code substitute and **35 passed in the editor** with the real API. All 188 unique Mocha names matched. The two subsets were disjoint and covered the entire original inventory.

These results apply to the working tree based on `a4fc8c6` with the local reference-workspace changes. The experiment leaves the package scripts, test files, extension code, dependencies and Mocha configuration unchanged. It covers the existing Mocha suite only. Installed VSIX, the Native Preview connection probe, native provider scenarios and workspace CLI comparisons have separate entry points.

## Decision after the experiment

All 188 cases now run under Vitest inside the real Extension Development Host. The project kept the editor API for the entire suite. [Migration verification](../../openspec/changes/migrate-tests-to-vitest/verification.md#real-editor-migration-for-38) records the startup race, inventory comparison and process boundaries. Use the [current test guide](../../tests/README.md#real-vs-code-runs) for development.

## Original recommendation

Move the portable cases to the package's existing Vitest configuration in small groups. Start with scheduling, accounting and coverage (104 cases). Keep the 35 editor cases in the current host until the startup trace failure is understood. Then evaluate replacing the Mocha entry point with the in-process Vitest adapter. Keep a real-host comparison during the migration.

The [probe](2026-12-24-vscode-vitest-probes/run.mjs) establishes feasibility. It uses experimental worker APIs and a shared process. Retaining Mocha for 35 tests costs less ongoing adapter maintenance if the Vitest upgrade and isolation risks outweigh the benefit of one framework.

## Inventory

The counts include parameterized cases. A Node candidate can exercise the existing assertions with supplied values or injected dependencies. The editor column preserves checks that rely on actual VS Code events, live documents, diagnostic ownership or activation. The classification is a migration recommendation based on the assertions and the measured split.

| File under [src/test](../../packages/vscode-extension/src/test/) |    Node | Editor | Evidence and migration boundary                                                                                                                                                                           |
| ---------------------------------------------------------------- | ------: | -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scheduling.test.ts`                                             |      94 |      0 | Controlled clock, synthetic documents, fake sessions and direct coordinator calls. Supply URI operations, subscriptions and watch creation.                                                               |
| `server-analysis.test.ts`                                        |      24 |      6 | Keep the virtual-document conflict, diagnostic publication and four dirty hidden contributor orderings in the editor. Supply trust, roots and model lookup for the rest. Retain disk and link operations. |
| `orchestration.test.ts`                                          |       1 |     13 | Only the configured versus inferred routing case uses the test-only router with known project paths. Keep tab tracking, document lifecycle and startup requests in the editor.                            |
| `coordinator-races.test.ts`                                      |       2 |     10 | The ninth-project eviction case uses synthetic documents. Idle after disposal needs a project path. Other races use real open, edit, save, visibility or close events.                                    |
| `native-connection.test.ts`                                      |      12 |      0 | Fake SDK and transport with an event subscription. Keep the existing separate live connection probe.                                                                                                      |
| `coverage.test.ts`                                               |       7 |      0 | Injected log sink. The default logger imports the editor even when the sink is supplied.                                                                                                                  |
| `declaration-navigation.test.ts`                                 |       6 |      0 | URI, position and range values with synthetic buffers, real files, symlinks, mapping and cancellation. Keep end-to-end Go to Definition coverage.                                                         |
| `coordinator.test.ts`                                            |       0 |      4 | Live visibility, changes across files, save behavior, dirty overlays and resident project eviction.                                                                                                       |
| `declaration-map.test.ts`                                        |       3 |      0 | Map decoding and path resolution. The navigation helper's workspace dependency can be injected.                                                                                                           |
| `work.test.ts`                                                   |       3 |      0 | Accounting against controlled sessions and an injected channel.                                                                                                                                           |
| `project-watches.test.ts`                                        |       1 |      0 | Real Node filesystem events, atomic replacement and duplicate suppression. Preserve as integration. The VS Code root watcher is incidental to this case.                                                  |
| `extension.test.ts`                                              |       0 |      1 | Actual extension registry, activation and exported API.                                                                                                                                                   |
| `logging.test.ts`                                                |       0 |      1 | Real editor changes and live configuration.                                                                                                                                                               |
| **Total**                                                        | **153** | **35** | **188**                                                                                                                                                                                                   |

None of the 13 files loaded in plain Node after changing only the test API. Even files with type-only VS Code imports have transitive runtime dependencies. The [Node substitute](2026-12-24-vscode-vitest-probes/node-api.mjs) models just the file URI operations used in this sample, positions, ranges, events, four fixture roots, empty tabs and inert workspace subscriptions. It cannot verify encoding edge cases, watcher fallback delivery, real editor ordering or provider behavior. The filesystem, timers, analyzers and assertions remain real wherever the original test uses them. Prefer explicit small dependencies when moving these tests. Avoid carrying a general imitation of VS Code into the default suite.

## Execution and controls

The [VS Code runner contract](https://code.visualstudio.com/api/working-with-extensions/testing-extension#the-test-runner-script) allows a custom module with an exported `run` function. The [current CLI](https://github.com/microsoft/vscode-test-cli) runs Mocha. The probe launches the same pinned editor, Native Preview installation and generated multi-root workspace with `@vscode/test-electron`, then calls Vitest inside that process.

- The [host adapter](2026-12-24-vscode-vitest-probes/host.mjs) implements a [custom pool](https://vitest.dev/guide/advanced/pool). It exchanges cloned messages in process. The host worker uses the pinned `vitest/worker` exports, marked experimental in the installed declarations. It cannot isolate files like separate processes.
- The [Vitest entry](2026-12-24-vscode-vitest-probes/vitest.mjs) supplies explicit imports for the four Mocha globals used here. It maps setup and teardown to beforeEach and afterEach. Vite transforms the actual TypeScript files. The host exposes the real imported VS Code API through a virtual module. Ordinary external resolution failed to load `vscode`. The probe disables transform caching across modes.
- A separate checkout had the extension's `.test-dist` absent before and after each Vitest invocation. The product still used its built `dist/index.js`. The full suite, both subsets and the focused activation test passed. The deliberately failing invocation returned status 1 with the expected assertion. Plain Node failed to import `vscode` in all 13 files.
- Three consecutive Mocha controls passed. Two exploratory Vitest invocations failed the [startup trace assertion](../../packages/vscode-extension/src/test/orchestration.test.ts#L301), once in the full run and once in the host subset. The reported hover run ID differed from the first logged analysis ID. The same file passed alone, both selections passed on repeat, and reverse path order passed in the final checkout. The cause remains open. Review the sequence of accepted and superseded attempts before changing either the assertion or the launcher. No retry or relaxed assertion is built into the probe.

## Verify the migrated suite

Run `pnpm --filter ts7-lit-extension test:integration` with the [pinned Native Preview archive](../../packages/vscode-extension/README.md#native-preview-archive) after a frozen workspace install. The [current workflow](../../tests/README.md#real-vs-code-runs) exercises the real Extension Development Host.

## Archived experimental procedure

The experiment used a local intermediate state based on `a4fc8c6`. That commit predates the reference setup and the experimental adapters. The later commit `239858b` includes those files and has already removed Mocha. No committed checkout contains both configurations. The commands below document the original procedure. Running them against migrated files would inject duplicate Vitest imports.

Tested on macOS arm64 with Node 26.12.1, pnpm 12.14.0, Vitest 5.1.2, Mocha 12.0.3, VS Code 1.140.0 (embedded Node 24.21.0) and Native Preview 1.0.2. Set [NATIVE_PREVIEW_VSIX](../../packages/vscode-extension/README.md#native-preview-archive) first. Use a fresh checkout for the no-test-build check. Run from the repository root with filesystem watching and desktop access.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm fixtures:reference
probe=docs/research/2026-12-24-vscode-vitest-probes
logs=$(mktemp -d)
test ! -e packages/vscode-extension/.test-dist
node --import tsx/esm "$probe/run.mjs" host-ordered > "$logs/host" 2>&1
node --import tsx/esm "$probe/run.mjs" node > "$logs/node" 2>&1
node --import tsx/esm "$probe/run.mjs" services-ordered > "$logs/services" 2>&1
node --import tsx/esm "$probe/run.mjs" host extension.test.ts
test ! -e packages/vscode-extension/.test-dist
pnpm --filter ts7-lit-extension test:vscode > "$logs/mocha" 2>&1
node "$probe/compare.mjs" "$logs/mocha" "$logs/host" "$logs/node" "$logs/services"
```

The [inventory check](2026-12-24-vscode-vitest-probes/compare.mjs) compares the Mocha reporter's unique case names and Vitest's file and suite identities. The modes `host` and `services` retain the default Vitest ordering. The `-ordered` variants sort files by descending path for a controlled replay. The split uses a study-specific name filter. The counts and filters must be revisited if the suite changes.

Run these negative controls separately. Each should exit with status 1. The second injects a failing test in memory.

```sh
node --import tsx/esm "$probe/run.mjs" plain
node --import tsx/esm "$probe/run.mjs" failure extension.test.ts
```
