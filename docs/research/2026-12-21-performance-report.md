# Lit editor performance

21 December 2026 · [Reproduce the comparison](#reproduce-the-comparison) · [Invalidation decisions](2026-12-21-editor-invalidation-decisions.md) · [Manual checks](../editor-acceptance.md)

**TS7 returned completions faster at the median in all 19 editing and repeat scenarios.** It also had a lower p95 in 18. Deleting a character from a tag name was the exception. Each analyzer returned the expected item, range and insertion on the first attempt for all 2,160 edit and repeat requests.

> **Historical study.** Run the commands below at [`b28ec7f`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad), which includes the original fixtures, probes and performance runner. See [Performance checks](../performance.md) for the current suite.

## Public comparison with legacy

The [Search fixture](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/tests/fixtures/editor-acceptance.mjs) imports Material Web 2.5.0, Lit 3.3.2 and 2,000 generated modules. Six pairs of fresh VS Code 1.151.0 profiles alternated launch order. Legacy used `runem.lit-plugin` 1.4.3 with the editor's TypeScript service. TS7 used Native Preview 1.1.0 and TypeScript 7.1.0-beta.

All times are in milliseconds. The [driver](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/docs/research/2026-12-21-performance-probes/driver.mjs) measures from the edit to the verified provider response, excluding menu rendering. Cold timing starts at file open and includes retries but excludes process startup. Repeat requests follow the same edit after 60 ms. For TypeScript edits, the driver requests an inherited event in the same file. Each row reports samples per analyzer, the median of profile medians and pooled nearest-rank p95.

| Operation                       |   n | Legacy median | Legacy p95 | TS7 median | TS7 p95 |
| ------------------------------- | --: | ------------: | ---------: | ---------: | ------: |
| Open to first event             |   6 |       1309.47 |          – |    1131.50 |       – |
| Event, insert                   |  72 |         23.31 |      39.02 |      14.40 |   31.28 |
| Event, delete                   |  72 |         23.24 |      27.01 |      15.20 |   20.30 |
| Event, repeat                   | 144 |          4.62 |       6.32 |       1.94 |    2.97 |
| Property, insert                |  72 |         23.51 |      25.60 |      14.82 |   18.45 |
| Property, delete                |  72 |         23.29 |      38.30 |      14.48 |   26.43 |
| Property, repeat                | 144 |          5.36 |       6.69 |       1.33 |    1.69 |
| Tag, insert                     |  72 |         24.98 |      26.44 |      15.99 |   22.30 |
| Tag, delete                     |  72 |         26.11 |      35.23 |      16.21 |   37.50 |
| Tag, repeat                     | 144 |          8.24 |       8.80 |       5.05 |    5.97 |
| Material property, insert       |  72 |         23.24 |      25.60 |      15.64 |   19.81 |
| Material property, delete       |  72 |         23.25 |      36.10 |      15.79 |   30.25 |
| Material property, repeat       | 144 |          5.31 |       5.95 |       1.38 |    1.74 |
| Method with explicit result     | 144 |         34.61 |      37.30 |      16.92 |   26.86 |
| Space in that method            | 144 |         34.46 |      37.54 |      17.62 |   23.64 |
| Method with inferred result     | 144 |         34.53 |      37.04 |      20.63 |   29.29 |
| Field type and undo             | 144 |         34.17 |      37.10 |      18.06 |   24.45 |
| Unfinished statement and repair | 144 |         31.52 |      36.96 |      17.84 |   27.79 |
| JSDoc and undo                  | 144 |         34.96 |      38.87 |      21.61 |   30.58 |
| Dynamic import and undo         | 144 |         60.03 |      64.57 |      23.21 |   31.69 |

### Variation across runs

The first tag deletion was the slowest in every TS7 profile. Excluding those six samples, p95 was 19.44 ms for TS7 and 28.57 ms for legacy. The table includes them. An earlier six-pair run put TS7 7.03 ms behind legacy at p95, above the 5 ms tolerance.

One result reversed on a separate monorepo with about 2,730 files and 6,610 import uses. For a method with an inferred return type, TS7 still had a lower median (22.70 vs 30.73 ms) but a higher p95 (42.60 vs 37.31 ms). This check had 40 edits per analyzer.

## Work per edit

A [separate trace](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/docs/research/2026-12-21-performance-probes/work.mjs) matched 66 edits to 66 accepted analyses in a 2,237-file program. Each edit checked the changed file's metadata twice, once per snapshot. No edit reparsed dependency JS or collected component classes. TS7 still listed program membership once per change.

| Edit                                                       | Source lookups | Indexed files | Import resolutions |
| ---------------------------------------------------------- | -------------: | ------------: | -----------------: |
| Event, tag or method with explicit result                  |             13 |             0 |                  0 |
| Property                                                   |             14 |             0 |                  0 |
| Inferred result, field type, incomplete statement or JSDoc |             16 |             1 |                  0 |
| Missing dynamic import or undo                             |             15 |             0 |                0–1 |

Lookups covered five distinct paths and included cache hits. In a [two-consumer test](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/packages/vscode-extension/fixtures/native-preview/editor-driver.mjs), growing the program from 77 to 327 files left work counts unchanged. A method edit with a stable signature checked one consumer. A field type change, incomplete statement or import change checked both.

## Successive imports

The [import driver](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/docs/research/2026-12-21-performance-probes/imports.mjs) added six imports per profile without requesting completions. Both analyzers delivered all 72 diagnostics before the next edit and within the interval. Each row covers 12 edits and includes debounce.

| Import            | Interval | Legacy median | Legacy max | TS7 median | TS7 max |
| ----------------- | -------: | ------------: | ---------: | ---------: | ------: |
| New component     |      500 |         414.2 |      420.3 |      185.2 |   195.8 |
| Already reachable |      500 |         415.2 |      420.5 |      178.6 |   187.1 |
| Missing module    |      500 |         412.2 |      416.3 |      171.5 |   182.1 |
| New component     |     1000 |         412.3 |      415.7 |      186.8 |   200.2 |
| Already reachable |     1000 |         414.0 |      418.2 |      179.1 |   187.9 |
| Missing module    |     1000 |         412.8 |      415.5 |      176.1 |   183.0 |

TS7 resolved one import per existing or missing module and two per new component. Only the first new component caused a package search. A change to import order could still reorder thousands of entries in memory.

## TS7 regression measurements

### Independent static fields and inherited utility calls

Three serial runs after the [inheritance fix](2026-12-21-editor-invalidation-decisions.md#inherited-attributes-in-compiled-packages) used the smaller [typing fixture](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/tests/performance/editor-typing.mjs) in VS Code 1.140.0 with Native Preview 1.0.2 and separate [core benchmarks](../performance.md#choose-a-scenario). Ranges show the lowest and highest results across runs. Each run used five fresh profiles or processes. Deletion measures the last Backspace through completion. Automatic prefixes stop at provider handoff.

| Operation                          |  Median range |     p95 range |
| ---------------------------------- | ------------: | ------------: |
| Open to Problems                   | 223.58–273.88 | 225.82–291.14 |
| Open to completion                 | 236.75–288.01 | 239.16–305.64 |
| Attribute                          |     7.84–8.79 |    9.86–11.00 |
| Boolean binding                    |     8.51–9.21 |   10.04–11.24 |
| Event                              |     8.33–9.03 |   10.25–23.66 |
| Property                           |     8.46–9.96 |   10.86–21.28 |
| Delete property name to one letter |    9.35–11.06 |   11.49–16.26 |
| Delete whole binding               |   13.29–15.32 |   14.13–17.75 |
| Automatic prefix                   |   18.07–19.20 |   19.55–20.97 |
| Repeat without editing             |     1.45–1.63 |     2.97–3.28 |
| Eager discovery, cold              | 197.78–199.27 |             – |
| Lazy scope, cold                   | 148.98–151.24 |             – |
| Large project, cold                | 450.30–456.13 |             – |
| Large project, warm                |     0.40–0.41 |     0.56–0.61 |

Attribute, property and event edits reused all 180 dependency edges and transferred only the edited file. The cold editor session used 205 RPCs versus 204 before the fix, with 253 source transfers in both cases. The 27 instrumented core operations retained their transfer counts. The final lockfile differs from the base, preventing a paired revision comparison.

**Window reload.** On the [three-tab fixture](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/packages/vscode-extension/fixtures/native-preview/reload-driver.mjs), F12 and completion both returned within 950 ms of reload when requested at activation, and within 980 ms when requested after diagnostics. Each path ran once, including window restoration.

**CLI.** Five fresh TS7 processes per configuration gave median times of 211.91 ms for two explicit roots and 412.77 ms for the full legacy fixture. Both selected the same input and reported the expected error with exit status 1.

## Reproduce the comparison

The measurements used a working tree based on `8d9aa0e9062bb7f2a851aadb9e9c8b3d83c764f1`, macOS arm64, Apple M4 Pro, Node 26.12.1 and pnpm 12.14.0. That base predates the published probes. Use a separate checkout of the report revision to reproduce the method. Run the following commands serially on an idle desktop. Adjust the executable and unpacked extension paths.

```sh
git worktree add --detach .worktrees/editor-perf-2026-12-21 b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad
cd .worktrees/editor-perf-2026-12-21
pnpm install --frozen-lockfile
pnpm perf:setup
pnpm build
pnpm --filter ts7-lit-extension build:test

export LIT_EDITOR_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Code"
export LIT_LEGACY_EXTENSION="$HOME/.vscode/extensions/runem.lit-plugin-1.4.3"
export LIT_NATIVE_PREVIEW_EXTENSION="$HOME/.vscode/extensions/typescriptteam.native-preview-1.1.0-darwin-arm64"
probe=docs/research/2026-12-21-performance-probes/compare.mjs
results="$(mktemp -d)"

node "$probe" --size 2000 --pairs 6 --edits 24 --output "$results/typing.json"
node "$probe" --size 2000 --pairs 2 --edits 6 --intervals --output "$results/imports.json"
node docs/research/2026-12-21-performance-probes/summarize-imports.mjs "$results/imports.json"
node "$probe" --size 2000 --pairs 1 --edits 6 --trace --output "$results/trace.json"
node "$probe" --size 2000 --pairs 1 --edits 6 --work --output "$results/work.json"
```

The last two commands collect work counters separately from timing. For the pinned checks, set [`NATIVE_PREVIEW_VSIX`](../../packages/vscode-extension/README.md#native-preview-archive) to the 1.0.2 archive. Run the first command three times for the ranges above.

```sh
pnpm perf template edit checker eager lazy large large-edit large-member parser editor-typing editor-discovery
pnpm perf cli cli-scope
node packages/vscode-extension/fixtures/native-preview/editor-project.mjs
pnpm --filter ts7-lit-extension package:vsix
pnpm --filter ts7-lit-extension test:installed
```

### Accepting suggestions in a focused editor

From the same historical checkout, run the [insertion check](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/b28ec7f6d542d7dd4fa760b825f157fc36d3d0ad/packages/vscode-extension/fixtures/native-preview/markup.mjs) separately and keep the window focused.

```sh
LIT_TEST_SHOW_WINDOW=1 node packages/vscode-extension/fixtures/native-preview/run.mjs --markup
```

### Running the probes after the fixture migration

The [current probe](./2026-12-21-performance-probes/compare.mjs) uses the checked-in reference workspace. A short migration check used `--size 32 --pairs 1 --edits 6`, VS Code 1.140.0 and Native Preview 1.0.2. The typing comparison, import intervals, editor-only control and interval summary ran successfully.

The original counter limits are specific to the study revision. The unchanged probes at [`28dedc6`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/28dedc6afb9ec99aab8378118e9e84b9dde51411) and the migrated probes both exceeded two limits on this small input. With `--trace`, the first event insertion recorded 32 artifact checks. With `--work`, an existing import visited 206 strategy files. Both limits were zero. Use the pinned revision above to reproduce the original study and the [current performance checks](../performance.md) for revision comparisons.
