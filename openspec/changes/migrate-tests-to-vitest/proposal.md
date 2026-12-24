## Why

[#38](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/38) needs reproducible suites for contributors and CI. The current workflow duplicates builds, compiles selected helpers separately and mixes historical comparisons with project regressions.

## What Changes

- Adopt Vitest for TypeScript tests after the [runner experiment](../../../docs/research/2026-12-24-test-runners.md).
- **BREAKING** Make legacy comparisons manual and separate the functional, desktop and performance entry points. Expose four named workspace suites. Retire overlapping shortcuts and select focused cases via package scripts and Vitest filters.
- Let each package select and configure its tests. After one shared build, use pnpm to run two concurrent queues for the full functional suite. Keep desktop sessions serial and run the other packages in dependency order. Keep named suites and focused package commands independent.
- Typecheck all project-owned tests and performance drivers. Run source drivers with scoped TypeScript resolution and keep preparation outside measured operations.
- Build once per aggregate run and keep production, installed package and real editor checks in their actual hosts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `package-testing` defines suite discovery, preparation, independent commands and isolation of historical comparisons.

## Impact

Root tooling, package test scripts, fixtures, tests and guidance change. The parity matrix retains its evidence and status requirements. Product APIs, benchmark methodology, reference workspace expansion and CI workflows are outside this migration.
