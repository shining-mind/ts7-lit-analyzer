# Coverage audit for #38

The comparison starts at `28dedc6`. The [experiment](../../../docs/research/2026-12-24-test-runners.md) sampled 414 cases. The migration check used the entire project-owned functional inventory, with separate runs for historical cases and real hosts.

## Test identity

The original Node run covered 1,275 checks across the three non-editor packages, co-located rules, workspace entry points, performance harness, integration tests and mixed CLI baseline. It excluded offline installation, editor hosts and upstream tests.

| Original checks                             | Destination                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1,146 top-level cases                       | Vitest with unchanged names, including all 328 focused rule examples                                             |
| 9 declaration groups with 112 nested checks | 9 Vitest suites containing 112 independently selectable variations and 3 checks extracted from the parent bodies |
| 4 legacy or mixed CLI checks                | 4 manual historical checks plus 2 independent TS7 cases for plugin settings and literal casing                   |
| 4 workspace entry checks                    | Vitest with direct Node loading and module hooks                                                                 |

The first migration pass produced 1,265 unique file and test name pairs. The pre-split headless JUnit report included four public entry checks and the offline consumer for a total of 1,270 checks. Two additional unit checks for the host launcher and pinned archive moved from the VSIX suite into the desktop-independent run. The nine parent groups are suites. They no longer add nine tests to the count.

## File assignment

The four package inventories and the separate workspace configuration originally matched all 103 files from the combined configuration exactly once. The removed smoke shortcut selected 60 of those files and owned no unique checks. The CLI split moved its executable checks into `e2e/` and separated three integration cases into a sixth file. Four CLI and editor comparisons previously launched by the extension now report individual results in the workspace consistency suite.

Discovery owns 36 files, core 34, CLI 6, VS Code 2 and the workspace 26. Nine temporary test files across package and workspace directories were each discovered once, including a manual legacy test with a unit suffix. The 138-file inventory comprises the following groups.

| Runner             | Files | Scope                                         |
| ------------------ | ----: | --------------------------------------------- |
| Vitest unit        |    14 | 51 checks                                     |
| Vitest integration |    83 | 1,187 checks                                  |
| Vitest CLI         |     4 | 31 checks                                     |
| Vitest packaging   |     1 | Offline consumer                              |
| Vitest VSIX        |     1 | 8 checks of the real archive and installation |
| Vitest consistency |     1 | 5 CLI and editor checks                       |
| VS Code Mocha      |    13 | Real extension host                           |
| Manual Vitest      |     1 | Pinned historical CLI                         |
| Manual Node        |    20 | Upstream TypeScript 5.2.2 tests               |

Standalone host drivers remain required through [the extension E2E command](../../../packages/vscode-extension/package.json). See the [command and fixture map](../../../tests/README.md) for reproduction. The change leaves reference workspace expansion, performance classification and CI integration open.

## TypeScript and workload verification

All 104 default Vitest files appeared once in the five configurations after conversion. The workspace configuration excludes both installed fixtures and compiled performance output. A temporary copy of package tests under `tests/.test-dist/` confirmed that generated files do not add cases.

The original and compiled benchmark programs ran against the same product build with the same TypeScript and Node versions. The nine default scenarios retained all 45 operations and the same sample counts over five runs. RPC counts and source file counts matched. Three operations differed by at most 21 bytes per counter in protocol traffic. These checks cover workload comparability, not a performance budget or an editor timing comparison.

A follow-up ran six alternating pairs of the original and emitted drivers for `template`, `eager`, `parser` and `large-edit`. Two independent builds also completed the same compiled template workload. The metadata driver passed all four combinations of consumer count and manifest presence. The final desktop-independent run passed 51 unit, 1,187 integration, 31 CLI and one offline installation check.

## Earlier verification with Mocha

The workspace run built each package and installed each frozen fixture once. It ran discovery, core, CLI and VS Code in sequence, then the workspace suites. All 188 extension-host Mocha cases passed. Vitest passed 1,282 of 1,283 cases. The hidden editor run omits focus-dependent suggestion acceptance. The public import probe also rejected a deliberately missing built entry.

The saved-input consistency test intermittently times out waiting for `closed source changed on disk`. The same failure occurred with the original Node test from `28dedc6` against the same built products. Both runners also have successful isolated runs. The failing [editor fixture](../../../packages/vscode-extension/e2e/providers.ts) opens `alpha/card.css`, changes the documented part from `alpha` to `gamma` in the closed `alpha/card.ts` file and queries completion. During a failing run the extension received the file change, but TypeScript source verification rejected the refreshed project and subsequent attempts to reopen it. The underlying synchronization failure remains unresolved. The timeout and expected completion remain unchanged.

After preparing the [editor prerequisites](../../../packages/vscode-extension/README.md#native-preview-archive), run the current equivalent of this case from the repository root.

```sh
pnpm build
pnpm fixtures:reference
pnpm exec vitest run --config tests/vitest.config.ts --project consistency -t 'CLI and VS Code agree on SVG'
```

## Real editor migration for #38

The [earlier experiment](../../../docs/research/2026-12-24-vscode-vitest.md) evaluated a split. The selected implementation keeps every case in a real VS Code 1.140.0 host with pinned Native Preview 1.0.2. The package no longer depends on Mocha or the VS Code test CLI.

- Compared the complete multiset of leaf test names from the original Mocha output with two Vitest JSON reports. Both runs passed the same 188 distinct names in 13 source files with one editor launch each. A file and name filter selected only activation. An unmatched name and a failing startup assertion both returned exit code 1.
- The failing trace contained a cancelled analysis and a later accepted result. Rewriting an unchanged file while restoring an unsaved overlay produced an unrelated disk notification. Cleanup now avoids that write. The assertion verifies exactly one accepted analysis and matches the hover's project, revision and run ID.
- The six native scenarios and eight packaging checks passed under Vitest. The installed extension ran with independent syntax-only and connected profiles, then a dedicated driver exercised reload. Hidden windows omit the focus-dependent suggestion acceptance step. The visible run is documented in the [test guide](../../../tests/README.md#real-vs-code-runs).
- The old aggregate used 17 test-electron launches and one separate reload driver. Before the follow-up review, integration used one test-electron launch and E2E used 15 plus the reload driver. Launch counts exclude extension installation and internal window reloads. Manual runs of the two metadata matrices passed together in both orders, with separate CLI checks and cross-project completion, navigation and diagnostic controls.
- Converted all 26 JavaScript test programs under the extension E2E and helper directories and the workspace editor directory to strict TypeScript. Rechecked the Native Preview connection, consumer work for one and four files, CEM preload, editor batch cancellation, discovery, typing and declaration maps without emitted test files. The project still builds the real packages, reference dependencies and distribution archive.
- Without a desktop, a separate checkout with no historical directory passed a frozen install and all [desktop-independent commands](../../../tests/README.md#check-without-a-desktop). The run did not recreate the historical project or emit an extension test build.
- One aggregate run reported a TypeScript source synchronization error while deleting an unimported registration in [selective refresh](../../../packages/vscode-extension/e2e/selective.ts). The isolated scenario and the same step in the following aggregate run passed. No retry or relaxed assertion was added. To check this path, use `pnpm --filter ts7-lit-extension test:e2e -t 'selective project refresh'`.
- The repeated `pnpm test` aggregate passed 1,488 checks with four deliberate `FIXME #99` skips (two registry modes, CLI and editor). The standalone `pnpm test:e2e` passed 56 checks with the CLI and editor skips. Type checking, Oxlint, formatting and strict OpenSpec validation passed.

## Review of scheduling and driver lifetime at `c149b73`

- Running the two queues before changing coverage preserved 1,542 passing checks in 134 files and all four [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99) skips. The journal shows a single build, one frozen reference setup, overlapping queues and one invocation of each selected suite. A disposable pnpm workspace exercised failure in each queue, preparation failure and success. Each queue failure propagated after the other queue finished. Failed preparation started neither queue.
- The original drivers at `28dedc6` could also stall. The reviewed Vitest migration added a shorter outer timeout for the installed entry. The async owner now covers integration, desktop E2E, the package probes and cross-host checks. A host test selected by file and name ran once. An unmatched selection failed. The complete integration command still ran 188 tests in one Extension Development Host.
- Controlled-clock checks exercise both SDK phases and reload beyond the old test deadline. In an additional local run the actual installed VSIX passed with delays inside both SDK checks and before reload reported completion. Together the delays exceeded the old timeout. The inner deadlines and product were unchanged.
- Process tests exercise a stalled shutdown, cancellation, forced termination and a detached child whose parent has exited. The detached case failed before tracking the private working directory. The checks verify that the profile exists when the child receives the stop signal and disappears after exit. Real cancellation with an active language server during the workspace SDK session and during reload left no observed child PID or temporary root. The fallback for an already reparented process covers the launch directory and its immediate children. A process that leaves both the managed groups and those directories before inspection would be outside that lookup. The standalone installed check and native probes passed with relative archive paths.
- The visible markup check in a focused editor passed automatic value insertion and 32 suggestion acceptances. The default background run still excludes those focus-dependent interactions.
- The final aggregate at `c18dfe9` passed 1,550 tests across 136 files, with the same four skips. The eight additions are a provider timing check, four driver lifecycle cases and three metadata layouts. With the restored coverage, there are 19 test-electron launches including the integration host, plus the separate reload driver. The named unit suite passed 63 tests. The named E2E suite passed 65 with two existing skips. Type checking, lint, formatting and strict OpenSpec validation passed.

## Desktop lifetime recheck at `a6e7698`

- Finding 6 reproduced when a detached editor exited and left a server in the editor's group with a nested profile as its working directory. The previous finished hook returned with the server still alive. The corrected owner records the group of each descendant, including a member whose group leader has exited. It uses working directories anywhere under the private root to recover reparented children. This supersedes the earlier one-level lookup.
- The controlled Vitest context aborts after the editor exits. Its finished hook waits for the server to stop before the test body is joined. The server observes its profile when it receives `SIGTERM`, resists shutdown and checks the profile during the grace period. At hook completion both its PID and profile are gone. Enclosing timeouts at or below the cleanup reserve now fail before launch.
- A separate test makes `lsof` fail. The owner still finds the detached editor through its parent. That editor restores the lookup and starts a new server during shutdown. The owner finds and stops this last server on a subsequent scan. In another probe the lookup failed on every attempt. The driver stopped the known process, reported the failed verification and left its private directory intact. The probe checked ownership and removed it. The private root is exclusive to its launch. Processes that detach, lose their observed ancestry and leave that tree before inspection are outside this lookup.
- The standalone reload path at `28dedc6` and `a6e7698` waited for the direct child only. The new direct reload and installed commands use the same process owner as Vitest. A setup failure with an invalid archive verified cleanup of a surviving server. Both commands also passed with a real, locally built VSIX and relative archive paths, including both SDK modes and the passive and early reload requests.
- In separate real runs, sending `SIGTERM` to each Node owner with an editor and language server active produced a failing exit with no observed surviving processes or remaining root. A preliminary signal sent only to a version manager's wrapper did not reach Node. That run completed normally and was excluded from the cancellation evidence.
- At `4eaa16d` the full functional run passed 1,554 tests across 136 files, including all 188 real host integration cases and all eight desktop lifetime tests. The four existing [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99) skips and 19 test-electron launches were unchanged. The four new cases exercise orphan cleanup through the Vitest hook, a failed lookup during shutdown, invalid enclosing timeouts and standalone reload setup failure.
