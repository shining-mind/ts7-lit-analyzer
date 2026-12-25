# Running the analyzer tests

Use Node 26 and pnpm 12.14.0. Start with `pnpm install --frozen-lockfile` at the repository root. The [workspace scripts](../package.json) run unit tests from source. Integration and E2E commands build the products and prepare the reference workspace once per run. Run one command at a time in each checkout. Run `pnpm build` before the first `pnpm typecheck` in a fresh checkout. The strict check resolves declaration files from the built packages. A full `pnpm test` already includes this build.

| Command                   | Scope                                                                                  | Desktop                   |
| ------------------------- | -------------------------------------------------------------------------------------- | ------------------------- |
| `pnpm test:unit`          | Isolated modules and deterministic benchmark helper checks                             | No                        |
| `pnpm test:integration`   | TypeScript sessions, rules, CLI contracts, package exports and real editor integration | Yes                       |
| `pnpm test:e2e`           | Built CLI, editor, VSIX, offline installation and CLI and editor agreement             | Yes                       |
| `pnpm test:perf template` | Frozen fixtures and a selected [performance workload](../docs/performance.md)          | Only for editor workloads |
| `pnpm test`               | All functional suites with shared preparation                                          | Yes                       |

Desktop checks require the [pinned Native Preview archive and real VS Code host](../packages/vscode-extension/README.md#native-preview-archive). On headless Linux, run `xvfb-run -a pnpm test`. For a machine without VS Code, use the [desktop-independent checks](#check-without-a-desktop). Timing comparisons run separately. Use `pnpm perf:compare --base main template` for paired measurements with compatible lockfiles.

## Pull request checks

**Change scope** reads the [policy](./ci/scope.ts) from the base branch and compares the two event commits. Title and description edits leave existing results alone. After changing the target branch, [refresh the checks before merging](../CONTRIBUTING.md#required-pull-request-checks).

| Changed files                                                               | Build and code checks                                             | Tests and benchmarks |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------- |
| Documentation Markdown alone                                                | `pnpm format:check`                                               | Skipped              |
| OpenSpec Markdown or change `.openspec.yaml`, with or without documentation | Formatting and `pnpm exec openspec validate --all --strict`       | Skipped              |
| Any other change                                                            | Build, typecheck, lint, formatting and strict OpenSpec validation | Required             |

Documentation includes the listed project and package guides, this file and Markdown under `docs/` and `.agents/docs/`. Both sides of a rename must qualify. Fixtures, executable files, configuration, CI, unknown paths and empty diffs trigger full checks. If the branch is behind the base, differences introduced on the base can also require full checks.

The [PR trigger](../.github/workflows/pull-request.yml) runs checks when a PR opens, reopens or receives a new commit. **Build, types, lint and formatting** also validates OpenSpec when applicable. **Analyzer, CLI and package tests** includes offline installation. **VS Code extension tests** runs the real Extension Host and the installed VSIX.

The [checks workflow](../.github/workflows/checks.yml) uses separate Ubuntu x64 machines for static checks and each functional queue. [actions/setup-node](https://github.com/actions/setup-node) reads the [CI Node version](../.github/.node-version). [pnpm/setup](https://github.com/pnpm/setup) reads the exact `packageManager` version in [package.json](../package.json). [actions/cache](https://github.com/actions/cache) restores the pnpm store only for the same PR or default branch scope, OS, architecture, tool versions and both lockfiles. The trusted assessment skips the cache.

To reproduce a queue, install the pinned toolchain, run `pnpm install --frozen-lockfile`, then run `pnpm build` and `pnpm fixtures:setup`. Set up [Native Preview](../packages/vscode-extension/README.md#native-preview-archive) for the editor queue.

```sh
LIT_TEST_PREPARED=1 pnpm run _test:workspace
LIT_TEST_PREPARED=1 xvfb-run -a pnpm run _test:editor
```

Omit `xvfb-run -a` on a desktop. Set `LIT_JUNIT_DIR` to a fresh absolute directory per queue to retain separate Vitest reports, including the in-process Extension Host. Vitest provides [GitHub annotations](https://vitest.dev/guide/reporters#github-actions). The [summary step](../.github/actions/test-results/action.yml) reads JUnit XML with the Ubuntu runner's Python standard library and checks all expected projects together. A failed, missing, empty or entirely skipped required suite fails the job. Download the corresponding JUnit artifact within seven days to inspect individual failures and deliberate skips. The [focus-dependent check](#real-vs-code-runs) remains manual.

## TypeScript entry points

Use `pnpm test:unit` directly after a frozen install. Import isolated modules directly. Tests that load another workspace package at runtime belong in integration and use the real build. No project redirects workspace exports to TypeScript sources. The editor and performance helpers run from source without a separate test build. Node launchers use `tsx` and the real Extension Development Host loads the TypeScript drivers through its own process. The [in-process Vitest worker](../packages/vscode-extension/test/extension-host.ts) runs integration files directly in the editor. The [driver entry](../packages/vscode-extension/test/helpers/source-driver.ts) scopes `tsx` to E2E and benchmark modules that need relative source resolution. The installed extension, Native Preview and the public package imports keep their native loaders. Fixture builds produce the actual JavaScript, declarations and maps that the analyzer has to inspect.

## Run one package

Each package owns its scripts and Vitest projects. Run `pnpm test` from the package directory to prepare its inputs and run its full suite. Use `pnpm test:unit` for isolated tests. The other available suites depend on the package.

| Package configuration                                      | Additional coverage                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------- |
| [Discovery](../packages/cem-analyzer-ts7/vitest.config.ts) | Integration with TypeScript projects and sessions                   |
| [Core](../packages/analyzer-core/vitest.config.ts)         | Integration and co-located Lit rules                                |
| [CLI](../packages/analyzer-cli/vitest.config.ts)           | Filesystem integration and end-to-end checks of the built command   |
| [VS Code](../packages/vscode-extension/vitest.config.ts)   | Vitest in the real host, native scenarios and installed VSIX checks |

The root `pnpm test` command builds the products and prepares the reference once. It then uses pnpm to start two queues together. Both queues use the same read-only outputs and their own temporary projects.

| Queue     | Execution order                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| Editor    | Extension package, then workspace comparisons between the CLI and VS Code                                             |
| Workspace | Workspace unit, integration and offline installation tests, then discovery, core and CLI packages in dependency order |

The editor can use the built packages before their tests finish. Only one editor scenario runs at a time. The root waits for both queues and returns a failure if either fails. Do not start a second build or benchmark while they run.

Named functional suites use `pnpm -r --workspace-concurrency=1 --if-present` in dependency order. A package can omit suites it does not support. The [workspace configuration](vitest.config.ts) covers only tests in this directory. The [shared defaults](vitest-defaults.ts) allow four Vitest workers within a run. The [package preparation step](prepare.ts) skips repeated builds and fixture setup when invoked by a prepared workspace command.

From `packages/analyzer-cli`, use `pnpm test` for the full CLI suite, `pnpm test:unit` for source locations, `pnpm test:integration` for command parsing, public exports and filesystem contracts, or `pnpm test:e2e` for executable scenarios. From the repository root, use a pnpm package filter.

```sh
pnpm --filter @ts7-lit-analyzer/analyzer-cli test
pnpm --filter @ts7-lit-analyzer/analyzer-cli test:e2e -t 'plugin data'
pnpm --filter ts7-lit-extension test:integration orchestration.test.ts -t 'startup waiting'
pnpm --filter ts7-lit-extension test:e2e -t 'CEM barrel'
```

## Check without a desktop

Run the following commands at the repository root. Build once, then exclude the editor package from the recursive integration run. Use `LIT_TEST_PREPARED=1` only with fresh outputs.

```sh
pnpm test:unit
pnpm build
pnpm fixtures:reference
LIT_TEST_PREPARED=1 pnpm -r --filter './packages/**' --filter '!ts7-lit-extension' --workspace-concurrency=1 --if-present run test:integration
LIT_TEST_PREPARED=1 pnpm --filter @ts7-lit-analyzer/analyzer-cli test:e2e
pnpm exec vitest run --config tests/vitest.config.ts --project integration --project packaging
```

## Select or add a test

Pin the same Vitest version at the root and in each package. Use explicit Vitest imports, `node:assert/strict` for existing assertions and `t.onTestFinished` for temporary files and sessions. Vitest expectations can check spy calls directly. Use `vi.spyOn` for spies. Restore a spy explicitly if the original method must be used again during the test.

- Place an isolated `*.unit.test.ts` next to the module it imports. For example, [source.unit.test.ts](../packages/analyzer-cli/src/source.unit.test.ts) exercises its sibling `source.ts`. Check test helpers alongside their implementation. Workspace checks stay under `tests/`.
- Use `test/*.test.ts` in a package for integration with real TypeScript sessions or package contracts. Keep [focused Lit rule examples](../packages/analyzer-core/README.md#test-a-rule) in each rule's `rule.test.ts`.
- Put built command scenarios in `packages/analyzer-cli/e2e/` and CLI integration tests in `packages/analyzer-cli/test/`. The [command parser tests](../packages/analyzer-cli/test/command.test.ts) load the built package and its dependencies. Use `tests/legacy-*.test.ts` only for manual historical comparisons.
- Import local TypeScript test helpers through explicit relative `.js` paths. Vitest and `tsx` resolve these imports to source files. Unit tests can import the adjacent source. Integration and product tests use package exports or actual built files. Vitest launches plain Node for public entry points and the installed consumer. The VSIX and consistency suites exercise the real editor. Desktop-independent editor helper tests live in `packages/vscode-extension/test/helpers/*.unit.test.ts`. Editor integration tests in `packages/vscode-extension/src/test/` use explicit Vitest imports inside VS Code.

Pass a filename, test name or reporter option to the owning package. Use the workspace configuration explicitly for tests under `tests/`. Direct Vitest runs reuse existing builds and fixtures. Rebuild after changing production code.

```sh
pnpm --filter @ts7-lit-analyzer/analyzer-core test:unit semantics.unit.test.ts
pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test:integration snapshot-semantics.test.ts
pnpm --filter @ts7-lit-analyzer/analyzer-core test:integration no-unknown-slot/
pnpm --filter @ts7-lit-analyzer/analyzer-cli test --reporter=default --reporter=junit --outputFile.junit=../../.test-dist/cli.xml
pnpm -r --workspace-concurrency=1 exec vitest list --filesOnly
pnpm exec vitest list --config tests/vitest.config.ts --filesOnly
pnpm exec vitest run --config tests/vitest.config.ts tests/performance/
```

Each Vitest process reports separately. Choose a distinct JUnit output path for each run. A reporter flag appended to an aggregate shell command only reaches its last process. Use an absolute reporter output path in the Extension Host. An empty selection or a failed assertion fails the integration command.

## Choose a fixture

Use [createTestProject](project-builder.ts) for a focused reproduction. Each call creates an independent directory and registers cleanup immediately. The writer returns the absolute filename and preserves the exact text, including invalid JSON, a BOM or CRLF. Use relative paths inside the project. Symlink traversal is rejected.

```ts
const {root, write} = createTestProject(t.onTestFinished);
const configFileName = write('tsconfig.json', '{"include":["src"]}');
write('src/app.ts', 'export {};');
```

For product scenarios, run `pnpm fixtures:reference` and open the [checked-in reference workspace](fixtures/reference/README.md) directly or via **Reference workspace** with F5. Run `pnpm --dir tests/fixtures/reference dev` for the local Vite preview. Each mutable run uses an [offline copy](helpers/editor-acceptance.ts) with its own writable sources, linked libraries, Lit, Material Web and TypeScript. Use `pnpm editor:prepare ../lit-demo` with a new or empty destination. See [manual checks and scaling](../docs/editor-acceptance.md#reference-workspace).

A user-reported regression needs a primary unit or integration test at the responsible layer and a representative reference example exercised through the product. Keep deliberately invalid inputs separately selectable. Record unresolved product findings explicitly. Use [the shared card test](../packages/analyzer-cli/e2e/reference-apps.test.ts) to check both dependent applications against fresh CLI runs and prove the Playground input set excludes the card.

The [catalog scenario](scenarios/catalog.ts) supplies one change and exact saved findings to the CLI, editor comparison and benchmark. Run the built CLI check with `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:e2e catalog.test.ts` and measure it with `pnpm test:perf cli-catalog`. The workspace consistency suite exercises the default graph and a copy with 250 extra Search modules in VS Code. Keep the clean installation consumer and pinned historical project independent.

The [watcher readiness check](editor/workspace-watcher.ts) writes a temporary probe in the workspace or beside the closed source. It allows up to 30 seconds for a real VS Code event before starting the disk edit. This setup runs outside the measured interval. It never retries the component change or extends the deadline for the expected result.

The editor driver establishes observation of the closed declaration with a whitespace-only save. It then withholds one real hover while replacing the declaration three times through the VS Code filesystem. It replays overlapping change notifications through the extension's watcher before releasing the request and again after acceptance. The driver requires one accepted refresh, current navigation, no stale hover and no extra checks in Search. Provider execution includes the deliberate hold, which is reported separately. These observations are functional checks, not a latency budget.

For an external-update reproduction of [#103](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/103), follow the desktop setup, run `pnpm build` and `pnpm fixtures:reference`, then run the following command. This variant replaces the file by rename and relies on OS delivery for the burst. A missing notification or an extra check in Search fails the run.

```sh
LIT_CATALOG_ATOMIC=1 node --import tsx/esm tests/editor/editor-project.ts
```

## Real VS Code runs

`pnpm --filter ts7-lit-extension test:integration` starts one background Extension Development Host in a temporary profile. Vitest discovers `src/test/**/*.test.ts` there and excludes unit files. All files share the real `vscode` module, open documents, watchers and the activated extension. Restore changed files, close editors and dispose resources in each test. The worker runs serially. Avoid depending on the order of files.

`pnpm --filter ts7-lit-extension test:e2e` selects the [native scenarios](../packages/vscode-extension/test/e2e/editor.test.ts) and [VSIX verification](../packages/vscode-extension/test/packaging/vsix.test.ts). Vitest starts the corresponding desktop drivers serially and reports each selected test. Use `LIT_TEST_SHOW_WINDOW=1` with `-t 'markup editing'` to include focus-dependent suggestion acceptance. The [workspace comparisons](cli-vscode-parity.test.ts) run separately from the package suites.

The [desktop driver](../packages/vscode-extension/test/helpers/desktop-driver.ts) reserves 30 seconds of each Vitest timeout for cleanup. Choose an enclosing timeout longer than this reserve. The installed VSIX gets enough time for both SDK sessions and reload. On cancellation, the Vitest finished hook waits for the driver before releasing test inputs. The integration suite, standalone probes and direct installed and reload commands use the same process owner.

On Linux and macOS, the owner checks process groups with `ps` and uses `lsof` to find orphaned processes working anywhere inside its private directory. Keep unrelated processes out of that directory. The owner checks again after shutdown and retains the profile if it cannot verify that the processes exited. The [lifecycle tests](../packages/vscode-extension/test/e2e/desktop-driver.test.ts) exercise delayed phases, missing group leaders, failed lookups, cancellation, stalled shutdown and standalone setup failure.

For [F5](fixtures/reference/README.md), the workspace suite resolves the checked-in launch configuration and runs its pre-launch task with a fresh profile. Only the pinned Native Preview extension is installed. The installation CLI and editor share the isolated extensions directory. The editor gets only the F5 user-data directory. The driver checks the active SDK, inherited attribute completion and hover, and the two mapped definition targets in the checked-in sources.

| Scenarios                                                                          | Process boundary                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extension integration                                                              | One host with a fresh multi-root workspace per invocation                                                                                                                                           |
| Native Preview SDKs and CEM startup                                                | Separate cold starts for each SDK and each import shape                                                                                                                                             |
| Selective refresh and markup                                                       | Different projects, settings and editor state                                                                                                                                                       |
| Installed VSIX                                                                     | Separate syntax-only and connected profiles, then a dedicated reload driver that verifies restored tabs                                                                                             |
| Provider diagnostics, direct F5, shared card, Search sizes and mapped declarations | Keep their own startup inputs, disposable edits and independent work counts                                                                                                                         |
| Declaration metadata                                                               | Two fresh single-root sessions and two multi-root sessions in opposite folder orders. After each mutation the other consumer retains its completions, diagnostic count and local definition target. |

The workspace consistency suite runs all four metadata layouts automatically. To reproduce one after setup, run `node --import tsx/esm tests/editor/metadata.ts --matrix` with `--pair` for two folders and `--documented` to open the documented base first. Timing comparisons keep their own fresh processes.

## Extension host fixture ownership

All packages own their test selection and host helpers; persistent product projects live under `tests/fixtures/`, with focused layouts written to disposable roots. `createTemporaryProject` provides explicit disposal for standalone launchers, while `createTestProject` registers it with Vitest.

The former extension fixture inventory is preserved as follows:

- The nine orchestration files are literal inputs in [the workspace writer](../packages/vscode-extension/test/helpers/orchestration.ts), written before the integration host opens its four named roots. The two smoke files had no selected launcher or unique assertion and are retired.
- Native `canonical`, `cem-startup`, `cem-startup-driver`, `cem-startup-preload`, `isolation`, `markup`, `probe`, `providers`, `reload`, `reload-driver`, `run`, and `selective` live in [extension E2E](../packages/vscode-extension/e2e/). Provider, markup, discovery, and action helpers live in [extension test helpers](../packages/vscode-extension/test/helpers/).
- `editor-project`, `editor-driver`, `map-driver` and `verify-navigation` live in [workspace editor tests](editor/); `batch-run`, `batch`, `benchmark`, `consumers`, `declaration-maps`, `discovery-counters`, `discovery`, `performance`, `typing-fixture`, and `typing` live in [performance editor drivers](performance/editor/). The consistency suite selects the saved comparisons independently from package E2E. VSIX installation and reload remain package-owned.

The standalone launcher owns the temporary workspace until its host exits, including setup and launch failure. Check all real host selections, the installed VSIX and affected measurements after changing these drivers; unit checks cannot establish editor behavior.

## Measure a scenario

Choose the same names for `pnpm test:perf` and `pnpm perf:compare`. Use `--all --list` for the inventory or `--affected --list` to preview a selection without launching VS Code. Only the comparison assigns relative performance decisions. See [performance checks](../docs/performance.md) for the controls, snapshots, thresholds and [saved report formats](../docs/performance.md#read-and-render-results).

```sh
pnpm test:perf cli-reference cli-catalog
pnpm perf:compare --base main cli-catalog editor-catalog --format markdown
```

Register a new workload in [the registry](performance/registry.ts). Reuse product actions and assertions from [the shared scenarios](scenarios/) without importing Vitest into the measured process. Keep a primary functional regression test, verify a useful response in each session and collect counters in a separate process. Give scaling controls fixed sizes. Exercise the runner with `pnpm exec vitest run --config tests/vitest.config.ts tests/performance/` after preparing products and the reference.

The CLI comparison against the historical product remains a manual study. Prepare it with `pnpm fixtures:legacy` and run `pnpm perf legacy-cli-compare`. Keep it outside required checks and CI. Current workloads never prepare this project.

## Cross-package checks and historical evidence

The [CLI and editor suite](cli-vscode-parity.test.ts) owns the [declaration matrix](editor/metadata.ts), navigation, editor project and saved-input comparisons. Only the workspace runs these checks. The extension package can run its own editor scenarios without the CLI.

The project's tests define current behavior. Current tests must still work when the entire historical folder is absent. Only explicit historical commands install those dependencies. Regenerate HTML data with `node tests/generate-html-data.mjs` using the pinned root dependency. The manual [historical comparison](../docs/parity.md#reproducible-baseline) keeps the TypeScript 5.2.2 upstream runner isolated. For an intentional difference, assert the current behavior first and skip only the affected historical case with a reason and decision reference in its name. Keep upstream skips separate. Unexpected failures still fail the command.
