## Context

The [runner experiment](../../../docs/research/2026-12-24-test-runners.md) verified local helper resolution, isolation, diagnostics and reporting on 414 cases. Node's direct TypeScript execution required separate helper builds. Rstest required additional sandbox permissions here.

## Goals / Non-Goals

Provide independently runnable functional suites and preserve observable coverage. Keep the existing performance workloads, pinned historical project and real editor host. New performance scenarios and CI policy remain separate work in #38 and #95.

## Decisions

- Pin the same Vitest version at the workspace root and in each package that imports it. Use isolated files, strict TypeScript checks, existing assertions and local TypeScript helpers. Run all project-owned test files in Vitest, including public entries, offline installation, VSIX and host consistency. Launch plain Node subprocesses for public imports and the installed consumer to exercise actual resolution. Preserve Mocha inside VS Code.
- Group tests by their boundary. Co-located rules use integration fixtures. Benchmark driver correctness belongs to functional tests. Keep timed workloads separate.
- Each package owns its Vitest configuration, suite membership and commands. The separate configuration under `tests/` selects workspace checks only. Share execution defaults without a central list of package tests.
- Build and prepare frozen fixtures once before aggregate runs. Use recursive pnpm scripts with workspace concurrency one and the default topological sort. Keep file parallelism inside each package. Use pnpm filters for focused runs. Run offline installation and host consistency at workspace scope. This trades a single report and worker pool for independent package runs and bounded concurrent use of TypeScript and editor processes.
- Compile performance programs to `tests/.test-dist/` with the workspace compiler after building production packages. Keep the same path depth and relative imports as the sources. Execute emitted JavaScript with Node in fresh processes and reuse the exact same emitted trial and large fixture when comparing revisions. Vitest runs the TypeScript harness tests separately.
- Separate current CLI assertions from historical evidence even for shared inputs. Keep the saved-project host comparison mandatory.

## Risks / Trade-offs

- Runner transforms may hide broken exports. Retain native checks and avoid source aliases.
- Concurrent sessions consume resources. Limit workers and preserve cleanup after failures.
- A desktop may be unavailable. Document how to run unit, integration, CLI E2E and offline installation separately. Fail explicitly on missing full-suite prerequisites.

## Migration Plan

Record the existing inventory, migrate suites and compare results, then update commands and guides together. Revert the tooling, lockfile and test changes together to restore the previous workflow.
