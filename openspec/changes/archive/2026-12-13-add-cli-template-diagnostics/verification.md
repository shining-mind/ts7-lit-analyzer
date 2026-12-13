# CLI verification

Run `pnpm build` and `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke`. The package tests create their own temporary projects. Run `pnpm test:baseline` for the counter example with real Lit, and `pnpm test:packaging` to exercise the installed bin from an offline consumer. See the [README](../../../README.md#check-lit-templates) for manual commands.

## Compare eager and lazy collection

Run `pnpm perf:setup` and `pnpm perf template large` following the [performance guide](../../../.agents/docs/performance.md). Those scenarios time independent core operations. For the CLI's one-shot session choice, compare the following workloads in a separate experiment from the workspace root.

1. Use `createRegistrySession` in consumer mode with the configuration in `tests/fixtures/legacy`. Compare selecting `src/incompatible-type-binding.ts` alone and selecting all `src/**/*.ts` files.
2. Use `largeProject()` from [large.mjs](../../../tests/performance/large.mjs). Pass the generated files and a virtual configuration extending the fixture's `./tsconfig.json` with `include: []` and all generated paths in `files`. Compare the dashboard alone with all generated sources in sorted order. The dashboard imports every component but binds only the last card.
3. Repeat the full selection after inserting `<perf-card-N .count=${1}></perf-card-N>` for each earlier card at the start of the dashboard template. This keeps the original invalid binding while varying the number of components requiring member types.

For each workload, alternate eager and lazy order across five pairs of fresh sessions. Time from creation through awaited disposal. Validate membership before analysis. In lazy mode call `collectScope` once on the selected set with `projectSourcesOnly: true`. Analyze files sequentially using one template session. Compare complete diagnostics and issues per file before comparing median elapsed times. This excludes argument parsing, glob expansion, process startup of the CLI and rendering.

Use a separate instrumented pair with `collectTiming: true`. Check how many records in `registry.current().components()` have members, and compare request counts and bytes received from `registry.getTimingInfo()`. Keep local measurements in the conversation.
