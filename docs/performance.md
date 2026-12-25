# Performance checks

Use `pnpm test:perf` to measure a correct result on one build. Use `pnpm perf:compare` to compare the same work on two builds. Both commands select from the same [scenario registry](../tests/performance/registry.ts). Vitest checks the measurement code and its decisions separately.

## Prepare the workspace

Use Node 26 and the pinned pnpm version. Run from the repository root on an idle machine, with no other tests or builds in progress. Leave `TS_API_TIMING_DIR` and `LIT_PERF_RESOURCES` unset. The runner sets them for separate observations.

```sh
pnpm install --frozen-lockfile
pnpm test:perf --list --all
pnpm test:perf template edit
```

The list command previews selection without building products or opening VS Code. Measurements prepare the [reference workspace](../tests/fixtures/reference/README.md) and build the selected products outside the measured intervals. For repeated local work, `pnpm perf:setup` prepares the reference once and `pnpm perf <names...>` rebuilds products while reusing that preparation. No test compilation step is needed.

Editor scenarios require the [pinned Native Preview archive and real VS Code host](../packages/vscode-extension/README.md#native-preview-archive). The [manual checklist](editor-acceptance.md#short-pass) covers visible menus and insertion. Provider timings stop at the verified response.

## Choose a scenario

Both commands run nine focused core and parser scenarios by default. Choose names, `--all` for the whole current suite, or `--affected` to select by changed paths. Add `--list` to inspect the reasons. Shared analysis changes include downstream hosts. A CLI-only change selects CLI scenarios. Documentation-only changes can select none. Unknown impact selects the full suite. Historical comparisons require a separate command.

| Scenarios                                     | What one session exercises                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `template`, `edit`                            | Cold and warm analysis, providers and a reversible unsaved edit                                                  |
| `checker`, `eager`, `lazy`                    | Member types, full collection and on-demand lookup across installed packages                                     |
| `large`, `large-edit`, `large-member`         | A dashboard importing 500 components and Material Web, registration changes and a field-type update              |
| `parser`                                      | Adjacent comment expressions at 20, 40 and 80 and false textarea endings at 8, 16 and 32 thousand characters     |
| `metadata`                                    | One and four consumers of a linked declaration package, with and without a manifest                              |
| `memory`                                      | Separate heap and resident memory observations across analysis, edits and disposal                               |
| `memory-sustained`                            | One session with two templates, four warm-up cycles and 40 measured edit, deletion and recovery cycles           |
| `cli`, `cli-scope`                            | One selected file, different project sizes and independent third-root imports                                    |
| `cli-reference`, `cli-catalog`                | Full Catalog, Offers and Playground apps or two selected Catalog consumers, before and after a saved type change |
| `cli-batch`                                   | One and 16 inputs through the batch API and the built CLI on the 500-component graph                             |
| `editor`, `editor-typing`, `editor-discovery` | Cold startup, diagnostics, completions, deletion, cancellation and reuse across two open documents               |
| `editor-catalog`                              | Catalog startup, completion and navigation before and after a closed dependency changes on disk                  |
| `editor-consumers`, `editor-batch`            | One and four open consumers through the production extension or the public server session in VS Code             |
| `editor-navigation`                           | First and warm F12 in two dependencies with and without declaration maps                                         |

The [full-app check](../tests/scenarios/reference-apps.ts) and [saved Catalog edit](../tests/scenarios/catalog.ts) reuse the CLI E2E expectations. Each runs in a disposable copy. The Catalog editor benchmark uses real disk renames and verifies current diagnostics and provider results. Only the functional race test deliberately holds a request. Compare each app and saved state with its counterpart on the other build.

The `cli` scenario checks one diagnostic on one selected file under three configurations. The minimal control has two explicit roots. The reference input has a third unselected Lit import. The larger control keeps the selected input and adds 27 roots including a dashboard importing Material Web. Its integration test verifies the configured roots and dependency graph. `sourceFilesFetched` counts transfers, including repeats. It does not count selected files or unique source paths.

The `cli-scope` control keeps the same two explicit files and varies a third module. The compiler checks all three roots, including the unselected import of `Program` from `typescript/async`, the public TS7 API. The historical project uses the TypeScript 5 root export.

The fixed-size controls isolate parsing, registration, consumer fan-out and batch work. They expose each size separately and report growth between the extremes. Compare ratios and differences across revisions when investigating growth. No scale profile is required.

## Compare two revisions

```sh
pnpm perf:compare --base main --affected --list
pnpm perf:compare --base main cli-catalog editor-catalog
pnpm perf:compare --base main --head HEAD template edit
```

The default head is the working tree including local edits. `--head HEAD` selects the commit only. For a task starting with existing edits, capture the product state **before editing** and reuse the printed identifier.

```sh
before="$(pnpm perf:compare --capture)"
pnpm perf:compare --base "$before" --affected
```

A capture stores local product inputs under `.test-dist/perf-snapshots/`. Keep the referenced commit available. A capture does not retain historical test code. At comparison time the runner freezes the current measurement drivers, helpers and prepared reference once, then builds each endpoint in a temporary directory. Each build resolves its own workspace packages. A new reference example applies equally to both builds.

Only compare trusted revisions. The runner checks the installed and requested product dependency graphs, including the SDK and build tools. A test-only lockfile difference can be compatible. Missing driver APIs, incompatible dependencies or mismatched samples fail the check. To compare two generations of the runner itself, run each revision's own suite separately and check the inputs and work counts before comparing the two independent series.

## Read and render results

Interactive terminals show tables. When redirected, standard output contains one versioned JSON document. Setup and progress use standard error. Use `--format json`, `--format markdown` or `--format terminal` to override the default. `--json` remains a shorthand. The separate `--capture` command prints the snapshot identifier for shell use, or a JSON object with `--json`.

```sh
mkdir -p .test-dist
pnpm perf:compare --base main template > .test-dist/comparison.json
pnpm perf:report .test-dist/comparison.json --format markdown > .test-dist/comparison.md
pnpm perf:report --format terminal < .test-dist/comparison.json
```

Rendering reads the saved report without running fixtures or products. `--verbose` includes the recorded evidence below the tables. Keep measurements out of version control.

- **JSON** uses `schemaVersion: 2`. Replay also accepts version 1 and marks newer evidence unavailable. Only version 2 is eligible for CI assessment. It records the command, environment, input identities, selection and `results` keyed by scenario. Each result contains a status, reason and attempts. Each attempt contains `head` and optionally `base`, with raw session samples, summary, work observations and applicable growth. Paired metrics include `deltaMs`, `deltaPercent`, `tailMs` and `tailPercent`. Missing tails and undefined percentages display as a dash.
- **Single measurements** use five fresh sessions for timed operations. The center is the median of session medians. MAD measures the dispersion of those medians. The p95 is the nearest-rank percentile across pooled repeats. Operations with only one value per session omit p95. Each memory workload records one instrumented trial per control without a relative verdict.
- **Paired measurements** alternate launch order for six pairs by default. The median table reports the median of within-pair differences and percentages. These can differ from subtracting the displayed medians. The separate p95 table compares the two pooled percentiles directly. Positive deltas mean slower. Use an even `--pairs` value, for example 12 on a noisy machine.
- **Work and memory** come from independent instrumented processes. Peak Node RSS includes the driver and its TypeScript loader. Native RSS is sampled and may miss peaks. Editor RSS covers the shared Extension Host. Compare like measurements using the same loader on both sides.

## Interpret the decision

A single successful run is `measured`. Correctness errors, invalid or missing observations and execution errors are `failed` and set a nonzero exit status. Check sample counts and require finite, nonnegative timings and integer counters. There are no per-revision performance limits. Deliberate omissions are `skipped`.

Each comparison attempt keeps the raw observations and reports matching counters in `workDeltas` with base, head and signed change. Markdown and terminal tables omit unchanged rows by default. Use `--verbose` to see them. A missing side has no delta. One instrumented run per revision cannot establish a trend. Review changes in calls, transfers and reuse alongside paired timings and memory.

The [comparison policy](../tests/performance/reporting/classification.ts) looks for a median change of at least 15% or a p95 change of at least 25%. To filter noise, the difference between revisions must also reach 5 ms for CLI and startup operations, 1 ms for other editor operations or 0.1 ms for other core operations. Directional median signals need at least 75% agreement. High MAD, opposite median and tail signals or fewer than four pairs limit the evidence.

**Interpreting p95 support.** The pooled p95 can move because several slow observations came from a single process. For a pooled change that clears both filters, compare the nearest-rank p95 within each independent process pair. The report shows how many pairs move in the pooled direction. Ties give no vote and remain in the denominator. A tail change needs agreement in at least 75% of pairs in each of two series for the same operation. With six pairs, five must agree each time.

Below 20 observations per session the nearest-rank p95 is the session maximum. The report shows the session size and keeps the pooled deviation visible for investigation. Such a tail alone stays inconclusive even after a repeat. A qualifying paired median can still confirm a change independently. A median-only signal in one series and a p95-only signal in another cannot confirm each other. Replaying a saved report preserves its recorded verdict.

The runner repeats a suspicious or noisy series once. A sustained slowdown on the same operation yields `regression`. A confirmed improvement with no unresolved slowdown yields `improved`. Differences within tolerance are `stable`. Insufficient, conflicting or observation-only evidence is `inconclusive`. Two pairs are useful for testing the harness. Relative performance decisions are review signals. A maintainer decides whether a trade-off is acceptable.

### Interactive providers

Use `pnpm test:perf editor editor-catalog editor-typing editor-navigation editor-consumers` with the [desktop prerequisites](../packages/vscode-extension/README.md#native-preview-archive). The provider table reports median waiting and execution times from a separate instrumented Extension Host. End-to-end samples come from the normal host. A prepared answer can have zero execution time.

The `providers` arrays in the observations contain the operation, request ID, provider kind, file name, document version, offset, outcome and both durations. Each verified command must match one successful `work.feature` event during the command. A missing, ambiguous, stale or cancelled request fails the workload. The controlled hold used by the functional race test stays outside these measurements.

For `editor-typing`, inspect `observations.work.deletionKeys` and `bindingDeletionKeys` alongside the corresponding work counters. Each entry records elapsed time and cumulative snapshot requests after a keystroke. Both sequences schedule keystrokes every 25 ms from the start of the burst. The seven-key sequence should finish before the first maximum wait. The 33-key sequence should cross one maximum wait before the final completion request. Compare how many updates and scans each revision performs. An intermediate snapshot can finish before the next keystroke or be cancelled.

### Memory comparisons

Run `pnpm test:perf memory memory-sustained` for one observation or `pnpm perf:compare --base main memory memory-sustained` for alternating pairs. Each trial starts a fresh process and analysis session. The sustained control fixes a binding, removes the second template, restores the file and verifies the recovered diagnostic on a stable snapshot. It records a checkpoint after warm-up, halfway through the run and after the last cycle. An outstanding native child after disposal fails the workload.

Raw trials in each side's `resources` retain the driver heap, driver RSS and live native RSS in bytes. Checkpoints follow two event loop turns with explicit garbage collection in the instrumented driver. The independent peak observations and shared Extension Host readings remain descriptive. The attempt's `resources` table compares matching checkpoints with paired deltas, medians and MAD. An increase can require review even when latency improves.

The initial calibration policy requires a 15% change and at least 4 MiB of heap or 16 MiB of RSS, with 75% pair agreement. MAD above both the absolute floor and 15% of the median signals noise. Fewer than four pairs cannot establish a change. A signal or noise receives at most one confirmation. Conflicting results stay inconclusive. These floors await same-revision calibration on hosted runners.

## Pull request measurements

For [full PR checks](../tests/README.md#pull-request-checks), the [workflow](../.github/workflows/checks.yml) compares the pull request's base and head commits on up to six dedicated Ubuntu x64 runners. The [selection](../tests/ci/selection.ts) combines the shared affected preview with `cli-reference`, `cli-catalog`, `cli-batch`, `editor-catalog` and `editor-typing` in registry order. Documentation and OpenSpec alone skip measurements and receive no performance verdict. The historical suite stays manual.

**Performance plan** chooses the group count from the relative cost of the selected scenarios. It assigns the most expensive remaining scenario to the lightest group. Each group runs its scenarios serially in registry order. Both revisions, all six pairs and the work observations for a scenario stay on one machine. In reporting mode, PRs use `--single-series`. A directional signal remains `inconclusive` without confirmation. To check a signal, rerun the printed command without `--single-series`. Different groups can run concurrently.

After PR checks finish, the [comment workflow](../.github/workflows/performance-comment.yml) updates a single comparison on the current PR. It starts working once installed on the default branch. The first PR can use the same [renderer](../tests/ci/comment.ts) manually. Only complete measurements for the current revisions qualify. The SHA pair identifies which revision a comment describes if a later run is skipped or incomplete.

The table counts each scenario once. Expand the legend for column definitions. For flagged operations, read the absolute values from base to PR. The median delta is the median of the paired percentage changes, so it can differ in size or direction from the change between the displayed medians. The p95 delta compares the two pooled percentiles. Bold values cross both noise filters. A dash means no scenarios in a summary cell or an unavailable measurement in the details. Memory rows compare paired bytes. For an otherwise stable operation with a paired increase of at least 30% below the minimum time delta, a separate table shows the time difference and percentage when at least five of six pairs are slower. This observation leaves the verdict unchanged.

Open **PR / Benchmarks (N)** for the group's reproduction command and live progress. The Actions log shows the scenario index within its group, attempt, revision and session, followed by the outcome and elapsed time. Progress goes to stderr so redirected stdout remains a single JSON document. Download the group's artifact for that run attempt to inspect `plan.json` (both SHAs, changed lockfiles and selection reasons), `report.json` (raw evidence) and `report.md` (rendered tables). Replay the JSON with `pnpm perf:report report.json --format markdown`. For new measurements, use the same head checkout, ensure both Git objects exist and run the printed comparison with the [desktop prerequisites](../packages/vscode-extension/README.md#native-preview-archive).

**Performance assessment** checks out the base revision in a fresh job, reconstructs the expected groups, reads every group's evidence for the current attempt as data and replays the shared statistical policy and reported work deltas. A successful measurement process can still report a confirmed regression or an inconclusive comparison. Inspect the scenario table to distinguish them from execution failures. A missing base verifier, including on the PR introducing the verifier, cannot yield a verified pass. Rerun the whole workflow to obtain fresh evidence.

When the base verifier is available, assessment starts once all groups succeed. On the first PR introducing the verifier, **Change scope** reports its absence. In reporting mode, inspect the group reports manually. Assessment is skipped and there is no verified verdict. Missing, stale or incompatible groups block the combined result. One comparison ID binds all group plans and reports.

By default, maintainers interpret the reports. Regressions and inconclusive results are informational. Invalid measurements, incorrect results and infrastructure errors still fail their jobs.

With `PERFORMANCE_REVIEW=required`, the review preflight waits for all required jobs to pass. **Performance decision** evaluates the prerequisites, current PR endpoints and any [required review](../CONTRIBUTING.md#performance-review). A confirmed regression is eligible for a review only when the environment already has designated reviewers. Uncertainty always blocks a successful decision.

Keep enforcement disabled until hosted calibration and the protected approval path have been verified. The assessment does not establish that candidate code produced truthful samples. Protect the workflows, workloads and policy through maintainer review before relying on them for merges.

## Scheduled runs and calibration

The [default branch workflow](../.github/workflows/performance.yml) checks at 03:17 UTC whether the latest full attempt succeeded on the current revision. A new SHA, failure, cancellation or unverifiable history triggers `pnpm test:perf --all --format json`. A successful schedule that skipped measurements does not count as a full attempt. The history check inspects up to 100 recent workflow runs. The job summary links the qualifying run when it skips measurements.

Use **Run workflow** on the default branch and select **full** to force the same suite. It includes the registry's fixed-size controls and both memory scenarios. When a distinct published revision is available, a separate paired comparison checks cumulative drift. A missing or incompatible release baseline gives no drift verdict.

Select **calibration** to compare the event commit with itself. To reproduce it, replace both occurrences of `HEAD` with that SHA and run `pnpm perf:compare --base HEAD --head HEAD --all --format json` under the same desktop setup. Repeat on fresh runners. Look for false regressions, persistent uncertainty and changes in work counts. Inspect the paired medians, p95 and dispersion before enabling required checks. Calibration changes no thresholds and cannot authorize a pull request or satisfy the nightly check.

## Previous measurements

- [Registry and template studies](research/2026-11-18-analysis-baselines.md) cover eager and lazy collection, memory and template analysis.
- [VS Code comparison](research/2026-12-21-performance-report.md#reproduce-the-comparison) pins the original fixture, probe scripts and checkout.
- For the original CLI configuration, run `pnpm fixtures:legacy` followed by `pnpm perf legacy-cli-compare`. Compare `ts7Explicit` with `ts7Full` for the two explicit roots and the entire 29-file configuration in the same project. These measurements include independent work and memory observations. The `Minimal`, `Empty`, `OneImport` and `Full` pairs exercise both CLIs. The `unselected` observations retain the four original third-root controls. This manual study is excluded from mandatory checks, CI, `--all` and `--affected`. It can be removed with the historical project.
