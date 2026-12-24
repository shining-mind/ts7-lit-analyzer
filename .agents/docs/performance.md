# Local performance checks

For runtime changes, **measure before editing** and capture any existing edits with `pnpm perf:compare --capture`. Use a commit only if it represents the actual starting state. Repeat the affected scenarios after editing. Use [the same registry](../../tests/performance/registry.ts) for agent checks, local investigation and future CI. Keep reports and snapshots local. Never commit timings or use a historical table in place of a starting measurement. Skip documentation-only changes.

## Run from the repository root

Follow the [workspace setup](../../docs/performance.md#prepare-the-workspace) with the pinned Node and pnpm versions. Run the TypeScript programs in `tests/performance/` through the pinned `tsx` loader. Build the products under test before timing. Use the same loader and harness on both revisions. Use the checks below to select a workload and verify its results.

| Command                  | Timed scenario                                                                                                                                                     | Checks performed                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm perf template`     | First and repeated eager analysis of two Lit templates, warm hover, definition and completion on an unfinished property                                            | Exactly one type error on the second `.count`, same document on repeat, correct number type, target file and completion                                                  |
| `pnpm perf edit`         | Correct a bad property binding in memory, reanalyze, remove the overlay and reanalyze. Each direction includes the registry change.                                | The error disappears, then returns at its original range on a different snapshot                                                                                         |
| `pnpm perf checker`      | Eager registry collection for one generated element with 1,000 numeric fields, including the first project build in `coldTotal`                                    | All 1,000 names and type texts, distinct read references, no issues and zero RPC for cached collection                                                                   |
| `pnpm perf eager`        | Full collection of the reference discovery project with Material Web, cached collection and member type queries                                                    | Local component and Material dialog found, zero RPC for cached collection, numeric `count`                                                                               |
| `pnpm perf lazy`         | First and repeated scope of `consumer.ts`, cached collection, enrichment of one component, first and repeated member type                                          | Same component identity across views, Material dialog found, zero RPC for cached collection, numeric `count`                                                             |
| `pnpm perf large`        | Lazy analysis of a dashboard importing 500 generated Lit component modules and the full `@material/web/all.js` entry, repeated analysis, hover and definition      | All 500 registrations plus Material dialog and slider, diagnostic on the last card, document reuse and correct property target                                           |
| `pnpm perf large-edit`   | Update the last imported card in the same 500-component graph with just the dashboard in scope (`rootOnly`) and with 20 imported files also active (`withImports`) | Each update replaces the registered tag, advances the snapshot and generation, and preserves overlay provenance, Material dialog and project membership for all 20 files |
| `pnpm perf large-member` | Change a field type on the last card of the same dashboard, enrich it and query its new type                                                                       | The type alternates between string and number with a current reference, stable declaration, new snapshot and generation, and Material dialog still present               |
| `pnpm perf parser`       | Warm `parseLitTemplate` on 20/40/80 adjacent comment expressions and 8/16/32k characters in a false textarea closing tag                                           | Following element and exact property name recovered at each size. Compare growth within each series.                                                                     |

Run `pnpm perf` for all nine scenarios. Combine names for targeted checks. Use `pnpm perf template edit large large-edit large-member` for template analysis and editor queries, `pnpm perf checker eager lazy large large-edit large-member` for discovery, checker and batching changes, and `pnpm perf parser template` for parsing and source maps. For cross-cutting changes run all nine. If the harness changes, use identical benchmark code for both measurements.

The [large project](../../tests/performance/large.ts) is synthetic and built in memory before timing. The `large` scenario measures analysis of one entry file in a large dependency graph. Editor queries exercise the core API. Run `pnpm --filter ts7-lit-extension test:integration` and `pnpm test:e2e` separately for VS Code behavior. Run `pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test:integration template-session.test.ts` for deterministic checks on 200 repeated tags and one readonly query per field. For lifetime or cancellation changes, also run the relevant [correctness suites](./tooling.md) and check retention and cleanup separately.

### Compare two revisions

Use `pnpm perf:compare --base main --affected --list` to preview selection. Substitute the starting SHA or `snapshot:<id>` when appropriate. Review the reasons and include any additional affected workload by name in a separate run. Use `--all` for broad changes. Both commands default to the nine core and parser controls.

- Use `pnpm perf:compare --base <start> --affected` for the working tree or supply `--head <ref>`. Run only trusted builds. Require the same installed product graph and compatible SDK. A test-only lockfile difference is allowed when product and build resolutions match.
- Use one frozen current harness and reference for both sides. A capture stores the product state including local edits. To validate a runner migration, also run the original suite in its own checkout. Distinguish changed fixture scope and loader overhead from changes in the product.
- Use six alternating pairs by default. Two pairs verify execution only. Use `--pairs 12` to investigate conflicting results. Review the [decision policy](../../docs/performance.md#interpret-the-decision), repeat evidence, deterministic assertions and work counters before attributing a change.
- Redirect a run to an ignored JSON file for [offline rendering](../../docs/performance.md#read-and-render-results). Report both medians, within-pair changes in ms and percent, a separate pooled p95 comparison, MAD, work counters and omissions. Explicitly label comparisons of independent sessions. Investigate confirmed regressions and explain the cause and trade-off. Leave acceptance to the reviewer.

### Optional host and memory scenarios

Use `pnpm test:perf cli cli-scope memory editor` for general host and memory checks. Select focused scenarios for specific changes. Leave `TS_API_TIMING_DIR` and `LIT_PERF_RESOURCES` unset. Keep the loader order in `driverImports` so a memory probe uses the same TypeScript loader. Only opt into `LIT_TEST_STATIC_DRIVER` for an editor driver whose imports finish before its first action.

| Command                                             | Scope                                                                                                                                                                                                                                               | Checks performed                                                                                                                                                                                                                                     |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm perf cli`                                     | Measure startup through exit for one input with 2, 3 and 29 roots. The largest control imports Material Web in an unselected dashboard.                                                                                                             | Verify identical findings, summary, stderr and status. Separate selected files, roots and source transfers. Check the actual dependency graph when comparing results.                                                                                |
| `pnpm perf legacy-cli-compare`                      | Run `pnpm fixtures:legacy` explicitly. Compare the TS7 CLI with the fixture's pinned legacy CLI, or set `LIT_LEGACY_CLI` to a built checkout's absolute `cli.js` path. Five fresh processes per product and project, reversing order on each trial. | Both products discover the same config in each directory. Compare two files, 27 additional empty modules, one legacy import in those modules and the original 29-file project. Check the same single error, product-specific coordinates and exit 1. |
| `pnpm perf cli-scope`                               | Five latency runs and one separate instrumented run per variant. Add a third, unselected root to the two-file case. Vary only its contents between an empty module, TS or core type imports, and a Lit type import.                                 | Check the same CLI output. Compare source fetches and payloads to identify the cost of expanding the project graph. Requires directory symlinks.                                                                                                     |
| `pnpm perf memory`                                  | Separate instrumented trials for `template`, `edit`, `large` and `large-member` with their usual repeat counts.                                                                                                                                     | Check correctness, inspect heap and RSS across work and disposal and require owned TS7 children to exit.                                                                                                                                             |
| `pnpm perf editor`                                  | Five fresh VS Code profiles with one counter consumer. Measure launch to test driver, launch to first correct Problems and open to first correct Problems, then warm provider commands and edits.                                                   | Verify actual SDK, hover type, definition target, completion text and replacement range. Alternate the invalid literal and require a fresh diagnostic with matching text, rule, severity and range.                                                  |
| [`pnpm perf editor-typing`](#typing-and-completion) | Five fresh profiles for typing and completion latency, plus a separate instrumented profile.                                                                                                                                                        | Compare median and p95 deltas. Check local updates, receiver reuse and dependency reads.                                                                                                                                                             |
| `pnpm perf editor-discovery`                        | Five fresh VS Code profiles. Open A (button and input), open B (button and table) and change only a binding literal in A. Both tabs stay open.                                                                                                      | Check fresh Problems with the exact literal, range and rule for each step in one configured project. Both consumers rely on a separate unopened registration file.                                                                                   |

For shared property changes run `cli-reference`, `cli-catalog` and `editor-catalog`. Check the full apps and compare each saved state separately. The [functional editor replay](../../tests/README.md#choose-a-fixture) includes an artificial delay. Keep it separate from ordinary provider latency.

Run `legacy-cli-compare` only for an explicit historical study. Exclude it from required checks, automatic selection and CI. Compare `ts7Explicit` and `ts7Full` inside the original project for the two explicit roots and the entire configured graph. The additional controls place the two CLIs in identical directories with zero helpers, empty helpers, a single import or the full helper tree. Compare the separate TS7 client and memory observations. Changes in end-to-end CLI time alone cannot establish compiler performance.

To reproduce the [pinned revision](https://github.com/runem/lit-analyzer/tree/a518bf7c84ac338a7e8ab3db9dad006c06144426) measurement, prepare the [upstream checkout](./research.md#upstream-checkout) and run from the repository root in a temporary shell:

```sh
set -e
tmp=$(mktemp -d)
git -C .upstream/lit-analyzer archive a518bf7c84ac338a7e8ab3db9dad006c06144426 tsconfig.json packages/lit-analyzer | tar -xf - -C "$tmp"
pkg="$tmp/packages/lit-analyzer"
(cd "$pkg" && npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org && node node_modules/typescript/bin/tsc --build)
LIT_LEGACY_CLI="$pkg/cli.js" pnpm perf legacy-cli-compare
```

The editor needs a desktop session, `unzip` and `NATIVE_PREVIEW_VSIX` set to the absolute path of the [pinned archive for the current host](../../packages/vscode-extension/README.md#native-preview-archive). On headless Linux, wrap the whole measurement command in `xvfb-run -a`. Profile setup and installation precede launch. Open timing starts after Native Preview activation. The edit interval includes the default 100 ms debounce. In the default `editor` scenario each warm command and edit gets a priming call followed by 20 samples. The end point is the command result or diagnostics event. Rendering is outside the measurement.

CLI and editor counters cover one whole additional TS7 client session per case. Match its PID and transport. Payload bytes are serialization estimates. Source fetches may repeat. Missing server timing and shared server RSS are `null`. CLI memory uses a separate run. Core and CLI report process peak RSS and the largest sampled RSS of an owned native child (25 ms timer using `ps` on macOS/Linux, `null` if unavailable). Sampling can miss peaks. Editor checkpoints in the instrumented run cover the shared Extension Host through document close. No forced GC is performed. These observations cannot establish retained memory per project or a leak.

#### Typing and completion

Run `pnpm perf editor-typing` on both revisions when changing completion, automatic triggers, edit classification, cancellation or scheduling during typing. Use the same [Native Preview setup](../../packages/vscode-extension/README.md#native-preview-archive), fixture and profile settings. After building, `pnpm exec tsx tests/performance/run.ts editor-typing --json` exposes the samples and work counters.

- Compare cold open and first completion separately from unchanged requests, single edits, rapid input, sustained deletion and automatic prefixes. The [runner](../../tests/performance/run.ts) uses ten repetitions for repeated typing cases. Single operations and key sequences have their own sample counts.
- Use paired median and p95 deltas to assess speed. Never use fixed latency limits for individual revisions. Verify the [typing sample counts and work contracts](../../tests/performance/editor-typing.ts). Inspect `observations.work` from the separate instrumented run. Local edits should retain project edges and enriched components without a full index pass or rereading dependencies. Check that long deletion bursts trigger work before the final request and that a new receiver is enriched on demand.
- Automatic completion timing stops at provider handoff. Use the [manual editor checks](../../docs/editor-acceptance.md#short-pass) for visible suggestions and actual insertion. Use `editor-discovery` for the effect on a second open file.

#### Editor discovery across snapshots

Run `pnpm perf editor-discovery` on both revisions with the same driver, SDK, profile settings and visibility. To obtain JSON after building, use `pnpm exec tsx tests/performance/run.ts editor-discovery --json`. Use the same harness files on the starting revision if it predates this scenario. The first open includes connection setup. Each interval ends at the expected fresh diagnostic, before the idle check. The edit includes debounce. These end-to-end times include Native Preview activity and cannot isolate TS7 program update cost.

Only the sixth profile loads a temporary copy of the bundled extension with observation hooks. Each step reports the following work since the preceding checkpoint, including retries.

- `snapshotRequests` and `resolutionChecks` count SDK snapshot and resolved-module calls. The client counters report actual transfers, including batching. The whole-session dump also includes teardown.
- `indexPasses` and `indexFiles` count full registration index refreshes and their input files. `classCollections` counts calls to the collector. `recollections` counts those for declarations already enriched at the previous checkpoint.
- `records` compares the three component objects by identity, including the initially indexed table. `reusedProjectEdges` compares dependency objects from the final project graph with the preceding graph. Rechecking an edge can retain its identity. The driver reports reuse independently of the latency checks so it can also run on a rebuilding baseline.

Keep the hooks aligned with the bundled class names. They use weak identity sets between checkpoints. Memory includes the shared Extension Host and instrumentation overhead. No production code, installed VSIX or timed bundle is modified.

Repeat the series before proposing fixture-specific budgets. Keep results in [#26](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/26). Run `pnpm test:e2e` separately for saved cross-host ranges, referenced unsaved changes and cancellation.

### Editing a large project

Run `pnpm perf large-edit` for changes to overlay handling, scope membership, or reachability. Each fresh process creates two independent lazy sessions with identical configured roots, imports, and edits. The order alternates between processes. Each session retains one previous snapshot. Only the registry update is timed. Initial collection, correctness checks and session disposal are outside that interval. Use `pnpm perf edit` separately to include template reanalysis and overlay removal.

Each session alternates the last card's tag between a replacement and the original for four updates. These updates take substantially longer than cached queries, so this scenario uses four samples per process and scope instead of twenty. Compare the median of five session medians and the nearest-rank p95 of 20 samples per scope. The separate counter process measures the first edit for each scope. Compare each scope across revisions first, then compare `withImports` against `rootOnly` within each revision. This estimates the net cost of editing with imported files in scope, including any differences in graph reuse. It does not isolate a single checker call.

Run `pnpm perf large-member` to exercise edits that require a full index refresh. Each of five processes primes a lazy session with the dashboard in scope and one retained snapshot. It then changes a field initializer on the last card four times. Each timed operation includes the update, enrichment and member query. Use the same median and p95 rules as `large-edit`. Check the first edit's counters separately.

## Read the output

- Keep the same machine, tool versions, fixtures, settings and workload. Run serially without other builds or tests. Record the revisions and relevant local edits.
- **Cold** — median of five fresh processes. `coldTotal` spans session creation through the first correct result, including lazy initialization. Startup of Node, module imports and fixture generation are excluded. OS caches may be warm. Creation and first operation are also shown separately. Parser timing excludes extraction.
- **Warm** — for the default core scenarios except `large-edit` and `large-member`, take 20 sequential samples per process after priming. Report the median of five session medians and the nearest-rank p95 of all 100 samples. Edit cycles start from the initial analysis. Single operations have no p95. `madMs` is the median absolute deviation across the five primary values.
- **Work** — one separate instrumented process measures RPC, bytes sent and received, and source files fetched as deltas per operation. Blank cells mean unmeasured. Use `pnpm exec tsx tests/performance/run.ts template --json` after building for raw samples on stdout. Replace `template` with the selected scenarios.
- Review the [absolute and relative thresholds](../../docs/performance.md#interpret-the-decision) and each repeat. A 4× input taking more than 10× as long and adding over 2 ms warrants investigation. Check sustained RPC, transfer or byte growth even when latency improves.
- Report commands, scenario, before → after, differences in ms and percent, variability, counters and skipped checks. Explain sustained regressions. Incorrect results and broken cache contracts fail immediately. Keep noisy timings out of unit test assertions.

## Selected template consumers

Use `cli-batch` and `editor-batch` with either measurement entry point for production batch behavior. For a separate same-build comparison against sequential calls, build with `pnpm build`, run `pnpm fixtures:reference` and set the [pinned archive](../../packages/vscode-extension/README.md#native-preview-archive).

```sh
pnpm exec tsx tests/performance/batch.ts cli sequential
pnpm exec tsx tests/performance/batch.ts editor sequential
pnpm exec tsx tests/performance/batch.ts cli batch
pnpm exec tsx tests/performance/batch.ts editor batch
```

Each size uses five fresh processes or profiles. The summary reports the median and median absolute deviation across trials plus pooled p95 for repeated operations. An independent instrumented process observes the file and generation at one built-in visitor factory per rule pass. TS7 client counts include non-checker operations. A source transfer can repeat. Neither metric counts rule passes.

- **CLI** selects one or sixteen files in the same 500-component project. Every consumer uses a shared tag and a distinct tag. The unselected dashboard imports Material and has its own error. The API replay uses the built CLI selector. `coldTotal` runs from configuration lookup through the first results. `first` includes admission and template analysis. `warm` repeats the selection 20 times on the same session after that first call. The sequential arm admits the whole scope once and then calls each single-file operation. The batch arm delegates admission to the core. The work trial reports separate client deltas for first and one warm operation. A further memory trial reports Node peak RSS and samples its TS7 child every 25 ms. Short spikes can be missed. `checkoutBinary` times the actual CLI in the checkout from Node launch through exit, including formatting. It must match the replay's list output exactly, emit no stderr and exit 1. Compare this metric across revisions since both arms launch the same binary within one checkout.
- **Editor** opens one or four consumers with distinct lazy tags in a clean Extension Development Host and calls the public server session directly. Each arm keeps its own project through both operations. The driver validates every open text and document version, retries synchronization lag with a deadline and calls `refreshProject` on the same project after the edit. `initial` and `edited` time template analysis only, before and after replacing the invalid literal in A. The fixture checks the expected diagnostic text and spans for every input. For A–D the initial sequential rule order must be A B C D A B C. The initial batch checks A B C D once on the final generation. After refresh, all enriched component records must retain their identity and both paths check A B C D once on the new snapshot. Socket counts cover the full client lifetime, including synchronization. Peak RSS covers the shared Extension Host and excludes the language server. Production scheduling and publication are outside this comparison.

Run `pnpm exec vitest run --config tests/vitest.config.ts tests/performance/` after building to exercise selection and the trace assertions with a real TS7 program and a substituted transport.

## Production editor consumers

Use `editor-consumers` to compare one and four consumers through the production extension. Time opening through the last correct Problems event and an equal-length disk edit of the shared declaration. The standalone `consumers.ts --baseline` mode exists only to reproduce older work before the current assertions.

A separate profile instruments the production host. Require one analysis start, one check per consumer on the same generation, one accepted publication and zero extra work during warm provider commands. A single start can make multiple synchronization attempts. Inspect `observations["1-open"].edit.work` and `observations["4-open"].edit.work` on both revisions when a budget fails. A cancelled start before the first check still counts. The standalone baseline flag allows extra passes. Keep this separate from `tests/performance/editor/batch.ts`, which invokes the public session directly.

### Declaration-backed consumers

Use `metadata` in the shared runner for current comparisons. Keep `pnpm exec tsx tests/performance/metadata.ts --before-recovery` for older studies that predate the isolated JS Program. It compiles a fresh linked library outside
the timed section, varies one and four consumer files with and without a CEM,
and records cold analysis, warm hover and mixed provider times. The isolated
driver observes TS7 snapshot creation and updates, configured projects, client
instances, consumer builds and temporary JS Programs. It verifies disposal
before warm queries. The counters also cover supplemental reads, bytes,
syntax parses and template passes. Warm requests must reuse the view and all
counters. For a separate instrumented process, pass `--resources <local-json-path>`
to include client totals and sample memory. Keep the output outside Git and
exclude this process from timing comparisons.

### Optional manifest comparison

After the same setup, run `pnpm exec tsx tests/performance/manifest.ts` on one build.
Use `--pairs 12` for a repeat and `--json` for raw samples. The default six
pairs alternate the order of two installations of the same synthetic package.
`base` omits the manifest and `head` advertises it through `customElements`.
Run each comparison serially. Each observation uses a fresh Node process
and TS7 session. Package compilation, imports and cursor lookup precede timing.

- `firstCompletion` measures lazy session creation through the first completion
  response at `<x-direct app|>`. It includes template analysis. With JS, both
  installations must suggest `appearance`. With declarations alone, only the
  manifest supplies that hint. The control measures a response without the alias.
- `fullIndex` measures eager session creation through `registry.collect()`
  in an independent process. Verify all four tags, the inherited alias and
  the independent documented attribute after timing.

The driver verifies the source of the binding and reports supplemental reads,
bytes, parses and `confirmedAlias` in separate counter runs. Compare paired
changes and median absolute deviations. The declaration-only comparison
includes extra coverage. These are core API measurements and exclude editor
startup. Keep local measurements outside Git.

### Declaration map navigation

Use `editor-navigation` for comparisons. The standalone `declaration-maps.ts --baseline` mode preserves the older provider study. Each arm opens two consumers sharing a
linked and a copied dependency. The control installs declarations alone.
The mapped arm also installs the implementation, original sources and emitted
declaration maps. Compare each arm with its own previous revision.

Five fresh profiles in the single-run suite measure launch to driver, opening to accepted analysis,
the first F12 in each dependency and repeated requests across both consumers.
A separate disposable extension counts navigation reads, bytes, decoded maps,
isolated syntax requests and releases, project opens and TS7 client work.
Counters are cumulative at cold analysis, after both first requests and after
the warm series. The driver checks exact origin, target and selection, unchanged
program membership, one resident project and no repeated reads or parsing.
Keep local output outside Git.
