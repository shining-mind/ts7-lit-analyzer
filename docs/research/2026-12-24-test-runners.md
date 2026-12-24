# TypeScript test runners on the analyzer suites

Can a runner load shared TypeScript helpers through relative `.js` imports while preserving checks of the built analyzer? This experiment for [#38](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/38) compared Node 26.12.1, Vitest 5.1.2 and Rstest 0.12.6 on macOS arm64 with pnpm 12.14.0 at `28dedc6afb9ec99aab8378118e9e84b9dde51411`.

**Decision.** Use Vitest for unit and integration suites. Both candidates solved helper resolution without a custom resolver. Vitest ran with the current agent sandbox, whereas Rstest needed permission to bind a local port. Node started fastest for a single small file. On the ten-file workload the difference between all three narrowed with four workers. Keep direct Node checks for built and installed entry points. Retain the real VS Code test host.

## Coverage

All three ran the same 414 distinct named tests from 34 files. The 71-test timing sample covered registry, semantic references, template extraction and ranges, TS7 discovery, tracing, public exports, the compiled CLI and one rule in both discovery modes. Additional runs covered every rule (328 cases, including 12 in the timing sample), CLI project behavior (24) and tagged templates (3).

- The two candidates kept Node assertions. The copies change runner imports, replace test cleanup with `onTestFinished`, and use the runner's spy with explicit restoration in the tagged-template case. Both load the actual rule fixture from TypeScript through a relative `.js` import. Node uses the prebuilt fixture in the repository's existing workflow. Strict type checking passed with both sets of copies present.
- A separate helper-only control failed as expected under direct Node type stripping and passed in both other runners. All three rejected an import of a missing `dist/marker.js` with `src/marker.ts` present. This is a limited negative control. Keep the offline package tests.
- Two files setting the same global marker passed with a single isolated worker. A deliberate assertion failure returned status 1 and pointed at the original TypeScript line in each runner. JUnit output parsed for passing and failing cases. Rstest required an explicit output file here because redirected stdout included a newline before the XML declaration.
- The initial Rstest run hit `listen EPERM` on IPv6 loopback in the sandbox. The comparison used the same unrestricted environment for all runners. This observation applies to this machine and runner configuration.

## Method and limitations

Run from the root of a dedicated experimental checkout. The probe generates sibling test copies and intentional failures. Use explicit file lists until the final archive step. Install the two pinned runners only in the experimental checkout. Transitive versions may differ on later installs. The [preparation script](2026-12-24-test-runners-probes/prepare.mjs) lists the measured files.

```sh
git worktree add --detach .worktrees/runner-study 28dedc6afb9ec99aab8378118e9e84b9dde51411
cp -R docs/research/2026-12-24-test-runners-probes .worktrees/runner-study/docs/research/
cd .worktrees/runner-study
pnpm install --frozen-lockfile
pnpm add -DwE vitest@5.1.2 @rstest/core@0.12.6
pnpm --dir tests/fixtures/legacy install --frozen-lockfile
pnpm build
probes=docs/research/2026-12-24-test-runners-probes
node "$probes/prepare.mjs"
node "$probes/compare.mjs"
node "$probes/summary.mjs"
node "$probes/checks.mjs"
node "$probes/checks.mjs" large
node "$probes/ci.mjs"
pnpm typecheck
node "$probes/finish.mjs" --archive-copies
```

The timing sample uses six rounds in all six runner orders per workload. Measure elapsed time from process launch to exit, including discovery, transforms, reporter and worker startup. Each invocation gets a fresh process. The filesystem and runner caches can be warm. The focused case runs the 12 registry tests in one file. The mixed sample runs all ten files with one and four workers. Tests are isolated by file. The Node path uses its default process isolation. Both candidates use forks. Product builds, installation and strict type checking are outside the timed interval. No other benchmark ran concurrently.

The local `.test-dist/experiment/report.md` contains medians, median absolute deviations, ranges and paired changes. Raw results stay outside version control. The larger functional runs were not benchmarked. Watch mode, a cold dependency install, memory, full mock migration, hosted CI, installed archives and the real editor host were outside this pilot.
