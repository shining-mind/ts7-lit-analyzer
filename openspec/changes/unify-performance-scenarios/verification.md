# Performance verification for #38

The migration has two independent checks. The first runs the original JavaScript suite on [the base revision](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/28dedc6afb9ec99aab8378118e9e84b9dde51411) and the TypeScript suite on the branch. This checks which operations survived the move. The second runs the same current driver and inputs against two isolated product builds. Only the second comparison can attribute a change to the selected revisions.

## Reproduce the current checks

Use the [local setup](../../../docs/performance.md#prepare-the-workspace) and [desktop prerequisites](../../../packages/vscode-extension/README.md#native-preview-archive) on macOS arm64. The verification used Node 26.12.1, pnpm 12.14.0, TypeScript 7.1.0-beta, VS Code 1.140.0 and Native Preview 1.0.2. Run the measurements serially. Use a disposable checkout with the historical project absent before installation for the removal check.

```sh
pnpm install --frozen-lockfile
pnpm test:unit
pnpm test
pnpm exec vitest run --config tests/vitest.config.ts tests/performance/
pnpm test:perf template cli-catalog
pnpm perf:compare --base 28dedc6 --head HEAD template cli-catalog
pnpm test:perf --all --list
pnpm perf:compare --base 28dedc6 --head HEAD --affected --list
```

The two complete commands below currently return a nonzero exit status for [#119](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/119). The consumer check can also fail intermittently. Run them separately and retain the output from each. Rendering saved evidence does not start a build or editor.

```sh
mkdir -p .test-dist
pnpm test:perf --all > .test-dist/current.json
pnpm perf:compare --base 28dedc6 --head HEAD --all > .test-dist/paired.json
pnpm perf:report .test-dist/paired.json --format markdown
pnpm perf:report --format terminal < .test-dist/paired.json
```

## Scenario coverage

| Workload                 | Evidence                                                                                                                                                                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core and parser          | All nine original focused scenarios retained 45 timed operations. Request and source-transfer counts matched for each of the 27 instrumented operations. Parser input sizes remain explicit.                                                                                                                                                    |
| CLI selection            | The same selected file, exit status, diagnostic, range and file count were checked with two explicit roots, three configured roots and 29 roots including the Material Web barrel. Compiler checks cover both the root set and imported declarations. The four third-root controls include a real TS7 `Program` import from `typescript/async`. |
| Saved application inputs | The built CLI checks the three apps and the two Catalog consumers before and after the edit. The same saved edit and assertions run in E2E. A real editor verifies current completions and navigation after an external disk replacement.                                                                                                       |
| Editor                   | Startup, diagnostics, hover, definition, completion, unopened registrations, warm typing, cancellation and deletion run in isolated real hosts. The two dependency layouts for mapped navigation retain their fallback checks.                                                                                                                  |
| Scaling                  | The registry fixes the sizes of the parser, batch, open-consumer and metadata workloads. Each declaration metadata case checks every consumer and 20 repeated provider responses per operation per consumer with and without a manifest.                                                                                                        |
| Memory                   | Separate instrumented processes report Node memory and sampled native memory. A memory-only comparison is inconclusive for speed. Host measurements include the TypeScript loader on both sides.                                                                                                                                                |
| Manual history           | With the optional project installed separately, `pnpm perf legacy-cli-compare` exercised nine series including the original two explicit roots and the full project with 27 helpers. Requests, transfers and materialized nodes matched the old runner for those two inputs and all four unselected controls.                                   |

The old configured CLI workload used the historical helper tree. The small reference configuration has a different graph. Source transfers can include repeated reads, so they do not count distinct files. Compare the original `cli` cases with `ts7Explicit` and `ts7Full` in the manual study. The independent `ts7Minimal` case uses a reduced copy of the input. [The historical controls](../../../docs/performance.md#previous-measurements) are excluded from required checks, automatic selection, paired comparisons and CI.

## Isolation and reporting

- Verified commits, working edits and captures with tracked and untracked inputs. Changing a driver and adding a reference file after freezing the workload left the two restored input trees identical. A modified capture, incompatible dependency graph, missing driver and mismatched sample shapes all failed explicitly. Temporary builds were removed after the failure probes.
- The full run and affected selection against the base selected the same 23 current scenarios without the historical directory. The explicit list, documentation-only selection, unknown paths and downstream selection have independent checks. No current scenario silently restored a dependency on the old analyzer.
- JSON output, terminal and Markdown tables were checked with redirected output, file and standard-input replay. Checks cover a missing registry, incorrect diagnostics, incomplete samples, dispersion, retries, confirmation, conflicting evidence, size labels and a changed p95 with an unchanged median. Invalid work never earns a speed verdict.
- Recomputed the summaries, work checks and classifications from saved evidence. The focused six-pair comparison found stable template and Catalog operations. The full run and its paired comparison reported the same 133 operations. Markdown and terminal replay matched the saved reports.

## Reproduced failures and limits

The old suite stopped on `editor-typing` before it could print a JSON report. Repeating the original benchmark and checking the recorded work reproduced the failure. The migrated benchmark records 97 work entries. The first semantic edit, `inferred0`, performs two module resolutions where zero are allowed, while all 180 project edges are reused. The [separate issue](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/119) tracks repeated documentation lookups. The budget and product behavior are unchanged.

The `editor-consumers` work check also exposed an intermittent second analysis start. The unchanged JavaScript driver and verifier at the base revision reproduced the same event sequence as the TypeScript driver. After one equal-length write to `lib/element.ts`, the directory notification can precede the workspace notification by more than the scheduler's disk debounce interval. The first run starts and is cancelled before checking the template. The next run checks the consumer once and publishes once. The test still requires exactly one start. The report retains the event lists for both consumer counts even when that assertion fails. This case is related to [#103](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/103). It does not explain an entire bulk workspace update.

One initial paired Catalog session timed out before the disk edit while awaiting a watcher event. A separate setup probe now leaves a gap for event delivery and has its own startup deadline. The measured edit and result deadlines are unchanged. The controlled notification replay in the consistency suite and the OS-only Catalog benchmark exercise different behaviors.

The pre-review single run at `c45fbe1` measured 22 scenarios and failed `editor-typing`. The full six-pair comparison against `28dedc6` classified 18 scenarios as stable. Metadata and editor batch results were inconclusive after confirmation. The memory scenario has no timing verdict. Both revisions failed the typing budget. The branch also recorded two analysis starts for one open consumer, with a single check and accepted publication. Replaying all four consumer traces reproduced that failure and verified the other three checks. Neither failed comparison received a speed verdict.

The [fixture verification](../share-test-projects/verification.md) and [Vitest migration](../migrate-tests-to-vitest/verification.md) record the functional checks. Timing samples and process traces remain local. Workflow publication and approval policy belong to [#95](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/95).

## Review of editor measurements at `c149b73`

- The original driver at `28dedc6` stopped the clock as soon as the provider resolved. The migrated driver included a presence assertion. The warm hover, definition and completion samples now end before checking the response. A controlled clock adds work to both the presence and semantic checks and verifies that the samples contain only the provider calls after warm-up.
- The original counter collector returned JavaScript objects. The migrated checkpoint type omitted two counters that were present at runtime. Deriving its work fields from the collector makes `snapshotRequests` and `parses` available to typed callers. The unit test reads both fields, distinguishes JavaScript parses from TypeScript inputs and checks that both counters reset.
- The [driver verification](../migrate-tests-to-vitest/verification.md) covers the two process lifetime findings. The [fixture verification](../share-test-projects/verification.md) covers all four metadata layouts, the reference launch and linked re-exports.
- After the review fixes, all 61 performance infrastructure tests passed. The full single run measured 22 of 23 scenarios, including `editor-consumers`. Only [#119](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/119) failed. The first inferred-type edit still required two module resolutions where the budget allows zero. No product or work budget changed.
- The snapshot of `c149b73` and the corrected implementation at `c18dfe9` ran two alternating pairs each for `eager`, `lazy`, `editor`, `editor-discovery`, `editor-consumers` and `editor-navigation`. Both sides passed the workload checks. The single and paired reports recorded the same workload digest. Each comparison was inconclusive by design with only two pairs. These checks cover execution and reporting, with no speed claim.
