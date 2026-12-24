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

## Local verification and remaining failure

The workspace run built each package and installed each frozen fixture once. It ran discovery, core, CLI and VS Code in sequence, then the workspace suites. All 188 extension-host Mocha cases passed. Vitest passed 1,282 of 1,283 cases. The hidden editor run omits focus-dependent suggestion acceptance. The public import probe also rejected a deliberately missing built entry.

The saved-input consistency test intermittently times out waiting for `closed source changed on disk`. The same failure occurred with the original Node test from `28dedc6` against the same built products. Both runners also have successful isolated runs. The failing [editor fixture](../../../packages/vscode-extension/fixtures/native-preview/providers.mjs) opens `alpha/card.css`, changes the documented part from `alpha` to `gamma` in the closed `alpha/card.ts` file and queries completion. During a failing run the extension received the file change, but TypeScript source verification rejected the refreshed project and subsequent attempts to reopen it. The underlying synchronization failure remains unresolved. The timeout and expected completion remain unchanged.

After preparing the [editor prerequisites](../../../packages/vscode-extension/README.md#native-preview-archive), reproduce the focused case from the repository root.

```sh
pnpm build
pnpm run fixtures:legacy
pnpm --filter ts7-lit-extension build:test
pnpm exec vitest run --config tests/vitest.config.ts --project consistency -t 'CLI and VS Code agree on SVG'
```
