# Tasks

[Issue #72](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/72) covers the shared evidence and the VS Code reporting change. Only the orchestrator runs performance checks, serially with no concurrent builds or tests.

## 1. Baseline and regression

- [x] 1.1 Before runtime edits, the orchestrator records the starting SHA in the session and runs `pnpm perf lazy large large-edit editor`. Check the expected scenario results and preserve the terminal output outside Git.
- [x] 1.2 Reproduce the false recovery in the host coverage tests with independent A and B. Verify the base logs a recovery on close and the regression expects silence followed by one fresh count on unchanged reopen.

## 2. Discovery and registry evidence

- [x] 2.1 Derive observed importers from the supplied program's scoped graph. Test an indexed but unreachable B, a transitive B that remains reachable, removal of the final edge, and repair without changing the importer. Verify unchanged issue multiplicity and resolution calls with timing on and off.
- [x] 2.2 Expose immutable observation evidence with the matching registry view and document its scope and optionality. Test an importer without components, retained old views, enrichment, independent owners of the same program and a cancelled or rejected refresh. Run the discovery and registry suites.

## 3. VS Code coverage

- [x] 3.1 Track each group's previous owners and compare them with current importer coverage or accepted template result files. Test silent disappearance, missing owner evidence, clean and unchanged reopen, a differing issue location, counts 2 → 1 → 2, simultaneous repair and loss, an unrelated close and one recovery after observed repair. Preserve order independence, range changes, multiplicity and detail privacy.
- [x] 3.2 Use the same final evidence in scheduled and interactive publications. Extend server analysis tests to assert unchanged history after version rejection, failure, cancellation, stale work or partial display. Verify a later fully accepted result updates both histories together, including silent removal.
- [x] 3.3 Exercise open, close, reopen and actual repair in a real Extension Development Host with Native Preview. Assert exact coverage events for independent and still-imported B, separate template and discovery repairs, closed-file Problems cleanup, eviction and restart. Wait for accepted publications before asserting silence. Run `pnpm build` and `pnpm test:e2e`.
- [x] 3.4 Update the extension README with the observed counts and silent close behavior. Compare the examples with the host's emitted normal and verbose events.

## 4. Integration verification

- [x] 4.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `git diff --check` and `pnpm exec openspec validate --all --strict`. Report failures and skips separately.
- [x] 4.2 The orchestrator repeats `pnpm perf lazy large large-edit editor` and runs `pnpm perf:compare --base <starting-sha> lazy large large-edit` using the SHA from 1.1. Compare timings and counters, investigate regressions and keep measurements out of Git.
