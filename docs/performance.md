# Performance checks

Measure the same workload before and after a runtime change. Run one series at a time on an idle machine. Keep the fixture, SDK and editor settings the same across runs.

## Prepare the workspace

From the repository root, install the workspace and benchmark dependencies. Repeat the fixture setup when their dependencies change.

```sh
pnpm install --frozen-lockfile
pnpm perf:setup
```

## Choose a scenario

Each `pnpm perf` command builds the workspace before timing starts. With no arguments it runs the nine core and parser scenarios. Select a smaller set for a focused check.

| Change              | Command                                    | What it measures                                                          |
| ------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| Template checks     | `pnpm perf template edit`                  | First analysis, repeated queries and edits that clear or restore an error |
| Component discovery | `pnpm perf checker eager lazy`             | Member types, full collection and on-demand lookup                        |
| Large projects      | `pnpm perf large large-edit large-member`  | Analysis and updates across 500 generated components and Material Web     |
| HTML parser         | `pnpm perf parser`                         | How parsing time grows with input size                                    |
| CLI                 | `pnpm perf cli cli-scope`                  | Process startup, project scope and reporting                              |
| Memory              | `pnpm perf memory`                         | Heap, process memory and cleanup after disposal                           |
| VS Code             | `pnpm perf editor`                         | Startup, first diagnostics and warm editor requests                       |
| Typing in VS Code   | `pnpm perf editor-typing editor-discovery` | Completion response time and work repeated across open files              |

Editor scenarios require a macOS arm64 desktop session and the [pinned Native Preview archive](../.agents/docs/tooling.md#native-preview-archive). The typing measurement ends when the provider returns suggestions. Use the [manual checklist](editor-acceptance.md#short-pass) to verify what appears in the editor.

## Compare two revisions

For core and parser changes, compare the working tree with its starting revision. Use `HEAD` for uncommitted changes if that commit is your starting point.

```sh
pnpm perf:compare --base HEAD template edit
```

The runner alternates the order of the two builds. Read `pairedMs` and `paired%` for the median difference within pairs. Positive values mean the working tree was slower. Check the warm 95th percentile and work counters before drawing conclusions. A faster run that returned the wrong diagnostic fails the check.

Report the commands, revisions, results and any skipped scenarios with the change. Keep local timings out of version control. The [measurement guide](../.agents/docs/performance.md#read-the-output) explains when to repeat a noisy run.

## Previous measurements

- [Registry and template studies](research/2026-11-18-analysis-baselines.md) cover eager and lazy collection, memory and template analysis.
- [VS Code comparison](research/2026-12-21-performance-report.md#public-comparison-with-legacy) compares completion times with lit-plugin.
