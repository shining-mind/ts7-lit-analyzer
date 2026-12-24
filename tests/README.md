# Running the analyzer tests

Use Node 26 and pnpm 12.14.0. Start with `pnpm install --frozen-lockfile` at the repository root. The [workspace scripts](../package.json) build the workspace once per functional run and prepare the required fixtures from frozen lockfiles. Run one command at a time in each checkout. Use `pnpm typecheck` separately for strict TypeScript checks.

| Command                   | Scope                                                                                            | Desktop                   |
| ------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------- |
| `pnpm test:unit`          | Isolated modules and deterministic benchmark helper checks                                       | No                        |
| `pnpm test:integration`   | TypeScript sessions, registry, rules, CLI filesystem contracts, metadata and public entry points | No                        |
| `pnpm test:e2e`           | Built CLI, editor, VSIX, offline installation and CLI and editor agreement                       | Yes                       |
| `pnpm test:perf template` | Frozen fixtures and a selected [performance workload](../docs/performance.md)                    | Only for editor workloads |
| `pnpm test`               | All functional suites with shared preparation                                                    | Yes                       |

Desktop checks require the [pinned Native Preview archive and real VS Code host](../packages/vscode-extension/README.md#native-preview-archive). For a machine without VS Code, use the [desktop-independent checks](#check-without-a-desktop). Timing comparisons run separately. Use `pnpm perf:compare --base main template` for paired measurements with compatible lockfiles.

## Run one package

Each package owns its scripts and Vitest projects. Run `pnpm test` from the package directory to prepare its inputs and run its full suite. Use `pnpm test:unit` for isolated tests. The other available suites depend on the package.

| Package configuration                                      | Additional coverage                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Discovery](../packages/cem-analyzer-ts7/vitest.config.ts) | Integration with TypeScript projects and sessions                          |
| [Core](../packages/analyzer-core/vitest.config.ts)         | Integration and co-located Lit rules                                       |
| [CLI](../packages/analyzer-cli/vitest.config.ts)           | Filesystem integration and end-to-end checks of the built command          |
| [VS Code](../packages/vscode-extension/vitest.config.ts)   | VSIX checks in Vitest, Mocha and standalone scenarios in real editor hosts |

From the root, workspace suites run the matching package scripts through `pnpm -r --workspace-concurrency=1 --if-present` in dependency order. A package can omit suites it does not support. The [workspace configuration](vitest.config.ts) covers only tests in this directory, including offline installation and CLI and editor agreement. The [shared defaults](vitest-defaults.ts) allow four Vitest workers within a run. The [package preparation step](prepare.ts) skips repeated builds and fixture setup when invoked by a prepared workspace command.

From `packages/analyzer-cli`, use `pnpm test` for the full CLI suite, `pnpm test:unit` for command parsing, `pnpm test:integration` for public exports and filesystem contracts, or `pnpm test:e2e` for executable scenarios. From the repository root, use a pnpm package filter.

```sh
pnpm --filter @ts7-lit-analyzer/analyzer-cli test
pnpm --filter @ts7-lit-analyzer/analyzer-cli test:e2e -t 'plugin data'
pnpm --filter ts7-lit-extension test:e2e
```

## Check without a desktop

Run the following commands at the repository root. The first two commands build the workspace and prepare the fixtures needed for the direct Vitest invocation.

```sh
pnpm test:unit
pnpm test:integration
pnpm --filter @ts7-lit-analyzer/analyzer-cli test:e2e
pnpm exec vitest run --config tests/vitest.config.ts --project packaging
```

## Select or add a test

Pin the same Vitest version at the root and in each package. Use explicit Vitest imports, `node:assert/strict` for existing assertions and `t.onTestFinished` for temporary files and sessions. Vitest expectations can check spy calls directly. Use `vi.spyOn` for spies. Restore a spy explicitly if the original method must be used again during the test.

- Place isolated checks in `*.unit.test.ts` under a package's `test/` directory or in `tests/`.
- Use `*.test.ts` for core, discovery and workspace integration. Keep [focused Lit rule examples](../packages/analyzer-core/README.md#test-a-rule) in each rule's `rule.test.ts`.
- Put built command scenarios in `packages/analyzer-cli/e2e/` and CLI integration tests in `packages/analyzer-cli/test/`. Keep command parsing in unit tests. Use `tests/legacy-*.test.ts` only for manual historical comparisons.
- Import local TypeScript test helpers through explicit relative `.js` paths. Import production code through package exports or actual built files. Vitest launches plain Node for public entry points and the installed consumer. The VSIX and consistency suites exercise the real editor. Desktop-independent editor helper tests live in `packages/vscode-extension/test/*.unit.test.ts`. Editor tests in `packages/vscode-extension/src/test/` run under Mocha inside VS Code.

Pass a filename, test name or reporter option to the owning package. Use the workspace configuration explicitly for tests under `tests/`. Direct Vitest runs reuse existing builds and fixtures. Rebuild after changing production code.

```sh
pnpm --filter @ts7-lit-analyzer/analyzer-core test:unit registry.unit.test.ts
pnpm --filter @ts7-lit-analyzer/cem-analyzer-ts7 test:integration snapshot-semantics.test.ts
pnpm --filter @ts7-lit-analyzer/analyzer-core test:integration no-unknown-slot/
pnpm --filter @ts7-lit-analyzer/analyzer-cli test --reporter=default --reporter=junit --outputFile.junit=../../.test-dist/cli.xml
pnpm -r --workspace-concurrency=1 exec vitest list --filesOnly
pnpm exec vitest list --config tests/vitest.config.ts --filesOnly
pnpm exec vitest run --config tests/vitest.config.ts tests/performance/
```

Each Vitest process reports separately. Choose a distinct JUnit output path for each run. A reporter flag appended to an aggregate shell command only reaches its last process. Mocha and the standalone editor scenarios report independently and fail the command on error.

## Cross-package checks and historical evidence

The [CLI and editor suite](cli-vscode-parity.test.ts) owns the [declaration matrix](editor/metadata.mjs), navigation, editor project and saved-input comparisons. Only the workspace runs these checks. The extension package can run its own editor scenarios without the CLI.

The project's tests define current behavior. Some TS7 tests need Lit from the pinned legacy fixture. Installing those dependencies does not execute the old analyzer. The manual [historical comparison](../docs/parity.md#reproducible-baseline) keeps the TypeScript 5.2.2 upstream runner isolated. For an intentional difference, assert the current behavior first and skip only the affected historical case with a reason and decision reference in its name. Keep upstream skips separate. Unexpected failures still fail the command.
