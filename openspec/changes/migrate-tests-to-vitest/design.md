## Context

The [runner experiment](../../../docs/research/2026-12-24-test-runners.md) verified local helper resolution, isolation, diagnostics and reporting on 414 cases. Node's direct TypeScript execution required separate helper builds. Rstest required additional sandbox permissions here.

## Goals / Non-Goals

Provide independently runnable functional suites and preserve observable coverage. Keep the existing performance workloads, pinned historical project and real editor host. New performance scenarios and CI policy remain separate work in #38 and #95.

## Decisions

- Pin the same Vitest version at the workspace root and in each package that imports it. Use isolated files, strict TypeScript checks, existing assertions and local TypeScript helpers. Run all project-owned test files in Vitest, including public entries, offline installation, VSIX and host consistency. Launch plain Node subprocesses for public imports and the installed consumer to exercise actual resolution. Run extension integration files serially in one real Extension Development Host. The [host experiment](../../../docs/research/2026-12-24-vscode-vitest.md) showed why Vitest needs an in-process worker and access to the actual editor API. Use fresh temporary inputs for each invocation.
- Let Vitest select desktop E2E scenarios and report failures. Keep process boundaries for cold starts, different SDKs, installation, restart, incompatible settings and independent project graphs. Keep desktop-independent integration selectable through pnpm filters.
- Group tests by their boundary. Co-located rules use integration fixtures. Benchmark driver correctness belongs to functional tests. Keep timed workloads separate.
- Each package owns its Vitest configuration, suite membership and commands. The separate configuration under `tests/` selects workspace checks only. Share execution defaults without a central list of package tests.
- Build and prepare frozen fixtures once before aggregate runs. The full command uses two concurrent pnpm scripts. The editor queue runs the extension package, then workspace consistency. The other queue runs workspace unit, integration and offline installation checks, then the remaining packages one at a time in dependency order. An extension test requires built dependencies and independent test inputs. It does not need results from the dependencies' test suites. Keep named suites sequential across packages, retain local worker limits and run benchmarks separately.
- Wait for both queues and propagate failure from either. Keep each editor profile isolated and release it only after its child processes exit. Bound desktop drivers independently of the enclosing Vitest timeout. Give cancellation, failed setup and stalled shutdown the same cleanup guarantees.
- Run benchmark programs from TypeScript with `tsx`. Copy the same source trial and fixture helpers into each paired build. Each trial resolves that revision’s own built product. Scope the editor loader to test drivers and keep measured work separate from setup.
- Separate current CLI assertions from historical evidence even for shared inputs. Keep the saved-project host comparison mandatory.

## Risks / Trade-offs

- Runner transforms may hide broken exports. Retain native checks and avoid source aliases.
- Concurrent sessions consume resources. Limit workers and preserve cleanup after failures.
- A desktop may be unavailable. Document how to run unit, integration, CLI E2E and offline installation separately. Fail explicitly on missing full-suite prerequisites.

## Migration Plan

Record the existing inventory, migrate suites and compare results, then update commands and guides together. Revert the tooling, lockfile and test changes together to restore the previous workflow.
