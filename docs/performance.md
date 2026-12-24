# Performance checks

The local benchmarks measure how long it takes to get a correct result and how much work the analyzer repeats. For a meaningful comparison, use the same fixture, SDK and settings on an idle machine and run one series at a time.

## Prepare the workspace

From the repository root, install the workspace and benchmark dependencies. Repeat the fixture setup when their dependencies change.

```sh
pnpm install --frozen-lockfile
pnpm perf:setup
```

## Choose a scenario

Each `pnpm perf` command builds the products before timing starts. The programs in `tests/performance/` run from TypeScript with `tsx`. To repeat an individual run against an existing build use `pnpm exec tsx tests/performance/run.ts template --json`. Node resolves the workload before operation timing starts. Editor launch-to-driver samples include host-side module loading. Use the same driver revision and loader on both sides. With no arguments it runs the nine core and parser scenarios. Select a smaller set for a focused check.

| Change               | Command                                    | What it measures                                                                    |
| -------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- |
| Template checks      | `pnpm perf template edit`                  | First analysis, repeated queries and edits that clear or restore an error           |
| Component discovery  | `pnpm perf checker eager lazy`             | Member types, full collection and on-demand lookup                                  |
| Large projects       | `pnpm perf large large-edit large-member`  | Analysis and updates across 500 generated components and Material Web               |
| HTML parser          | `pnpm perf parser`                         | How parsing time grows with input size                                              |
| CLI                  | `pnpm perf cli cli-scope`                  | Process startup, project scope and reporting                                        |
| Saved catalog change | `pnpm perf cli-catalog`                    | Cold CLI processes on the same consumers before and after a shared property changes |
| Memory               | `pnpm perf memory`                         | Heap, process memory and cleanup after disposal                                     |
| VS Code              | `pnpm perf editor`                         | Startup, first diagnostics and warm editor requests                                 |
| Typing in VS Code    | `pnpm perf editor-typing editor-discovery` | Completion response time and work repeated across open files                        |

The [catalog workload](../tests/performance/scenarios/catalog.ts) prepares five independent [offline copies](editor-acceptance.md#reference-workspace). Each sample measures two fresh CLI processes separately. The first must report two errors and the second must report one at a different location. Each run verifies the complete findings, summary, stderr and status. Generation, dependency copies, compilation, file replacement and assertions are outside the measured intervals. The two states exercise different diagnostics, so compare each state with itself across revisions.

For editor scenarios, follow the [Native Preview setup](../packages/vscode-extension/README.md#native-preview-archive). The typing benchmark measures the time until suggestions reach the editor. The [manual checklist](editor-acceptance.md#short-pass) covers what appears on screen and what gets inserted.

## Compare two revisions

For core, discovery and parser scenarios, compare the working tree with its starting revision. Use `HEAD` for uncommitted changes if that commit is your starting point.

```sh
pnpm perf:compare --base HEAD template edit
```

The runner alternates the order of the two builds. Read `pairedMs` and `paired%` for the median difference within pairs. Positive values mean the working tree was slower. Check the warm 95th percentile and work counters before drawing conclusions. A faster run that returned the wrong diagnostic fails the check.

For example, a lower median paired with a higher p95 means the typical request got faster while the slowest requests took longer. Repeat a noisy comparison with `--pairs 12` and look for changes in source reads or server calls.

CLI and VS Code scenarios run separately on each revision. Compare the same commands before and after the change. Include both revisions, the commands, results and any skipped scenarios in your review notes. Keep local timings out of version control.

## Previous measurements

- [Registry and template studies](research/2026-11-18-analysis-baselines.md) cover eager and lazy collection, memory and template analysis.
- [VS Code comparison](research/2026-12-21-performance-report.md#public-comparison-with-legacy) compares completion times with lit-plugin.
