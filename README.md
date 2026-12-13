# ts7-lit-analyzer

> Design-stage project. Packages and the editor extension are under active development; no supported release is available yet.

This project aims to provide type-aware Lit template diagnostics and editor features using TypeScript 7. It targets TypeScript projects that use Lit, including JavaScript-only dependencies consumed by those projects.

The goal is a drop-in replacement for the applicable TypeScript and Lit workflows of [runem/lit-analyzer](https://github.com/runem/lit-analyzer), including its `lit-analyzer` CLI, `ts-lit-plugin`, and `lit-plugin` editor experience. The first release aims for comparable functionality across the CLI and VS Code, while improving accuracy and usability where possible. Corrections to existing false positives or false negatives and any compatibility differences will be documented and tested against TypeScript and Lit semantics. This is a goal, not a claim of existing compatibility.

## Planned capabilities

- HTML and CSS highlighting, completion, hover, definition, diagnostics and fixes.
- Lit property, attribute, boolean, event and content bindings, including directives.
- Component discovery from source and declarations; optional Custom Elements Manifest metadata.
- A CLI suitable for local checks and CI, and a documented indexing API.
- Support for unsaved editor changes and project references.

Standalone JavaScript projects, full discovery for frameworks other than Lit, and browser-hosted analysis are outside the first release.

## Status and design

The overall analyzer architecture remains proposed. The `cem-analyzer-ts7` package implements tested TypeScript 7 component discovery with declaration authority, framework metadata, and snapshot-scoped semantic operations. One pipeline serves two verified modes: the default eager one-shot collection, and an opt-in lazy mode with deferred initialization, caller-scoped collection that grows incrementally, a project-wide syntactic registration index, per-component on-demand enrichment and type resolution from the current snapshot, serialization-time type materialization, a checker-confirmed candidate pre-filter, optional bounded snapshot retention, and generation identity on results. Lazy entries without enrichment report `not-collected` capabilities, never silent completeness. The TS7 program itself stays project-wide in both modes. Project-reference source redirection, logical operation cancellation, explicit overlay removal, and opt-in timing are implemented and covered by the [engine tests](packages/cem-analyzer-ts7/test/).

The `analyzer-core` package implements a tested, host-independent component registry foundation over the engine's records: framework-neutral CEM-composed contracts adopted from the engine, tag and declaration-identity lookups, attribute alias resolution, inheritance references, per-capability completeness, snapshot-scoped views, and a single-project registry session sharing one TS7 checker between embedded discovery and direct binding checks (see [component registry](docs/component-registry.md)). It also implements canonical Lit template extraction, virtual HTML with bidirectional UTF-16 mappings, immutable per-template caching, and a `TemplateAnalysisSession` for host-selected open project files. The current slice produces local `no-incompatible-type-binding` results for expression-only property and legacy-strict boolean bindings, `no-noncallable-event-binding` for event listener shapes, and host-neutral property completion, hover, and definition DTOs. Static literals are not expanded, ordinary attributes require separate converter-aware work, and these local checks are not a configurable rule system.

The VS Code extension now implements spawned editor-host orchestration: tab-based open/dirty document tracking, configured and inferred project routing, independent lazy registry sessions, `onType`/`onSave` analysis, debounce with maximum wait, cross-project unsaved overlays, stale-result rejection, logical cancellation, and configurable LRU residency. Its `normal`/`verbose`/`debug` Output levels control all timing and memory instrumentation; normal mode performs none of it. These behaviors are exercised in a real Extension Development Host by [`pnpm test:e2e`](packages/vscode-extension/src/test/). The extension does **not** yet register template diagnostics, completion, hover, or definition providers. Native-request cancellation is not available through the public TS7 client; native-preview pipe integration and runtime-complete VSIX packaging remain [#25](https://github.com/shining-mind/ts7-lit-analyzer/issues/25).

The CLI reports the core’s template diagnostics for expression-only property, boolean attribute and event bindings. VS Code delivery remains pending. Real component member types from current snapshots are verified for the supported bindings; arbitrary HTML metadata type construction and event payload checking remain outside the slice. [Performance measurements](docs/performance.md) provide reproducible small-fixture baselines and preliminary non-gating budgets; representative performance and adaptive memory policies remain [#26](https://github.com/shining-mind/ts7-lit-analyzer/issues/26).

See [architecture](docs/architecture.md) for the architecture, milestones, testing strategy and open questions. Remaining package names, copyright ownership and contribution process are pending maintainer decisions.

## Check Lit templates

The `ts7-lit-analyzer` executable checks one configured project per invocation. It accepts files, directories and quoted glob patterns. With no inputs it scans the current directory recursively, just like `ts7-lit-analyzer .`. Relative paths start at the working directory. The nearest `tsconfig.json` in this directory or an ancestor selects the project. Use `--project` to specify a configuration file or its directory.

To try the built CLI on the real Lit fixture, run these commands from the workspace root after installing the workspace dependencies.

```sh
pnpm build
pnpm --dir tests/fixtures/legacy install --frozen-lockfile
cd tests/fixtures/legacy
node ../../../packages/analyzer-cli/dist/bin.js --help
node ../../../packages/analyzer-cli/dist/bin.js src/counter-element.ts
node ../../../packages/analyzer-cli/dist/bin.js --format list --no-color src/incompatible-type-binding.ts
node ../../../packages/analyzer-cli/dist/bin.js --project . --format markdown "src/*.ts"
node ../../../packages/analyzer-cli/dist/bin.js
```

The component file passes. The last three commands intentionally include the invalid binding. The list report identifies the exact property name using one-based UTF-16 positions with an exclusive end.

```text
src/incompatible-type-binding.ts:6:4–6:9  error  Type '"bad"' is not assignable to 'number'.  (no-incompatible-type-binding)

Checked 1 file. 1 error.
```

The default `code` format marks the source span. Use `--format list` for compact output, `--format markdown` for tables, `--no-color` to disable terminal styling and `--version` for the installed version.

Directory scans include project-owned JS and TS sources, including JSX, TSX, CommonJS and ES module extensions. They include dotfiles and hidden directories but skip `node_modules` and version control directories. Explicit glob patterns follow Node.js matching rules. Declaration files and dependency sources can supply component types. Selecting either explicitly as a template input fails the run. Overlapping inputs are checked once.

| Exit | Meaning                                                                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Analysis finished without error diagnostics.                                                                                                         |
| `1`  | Analysis finished and found binding errors.                                                                                                          |
| `2`  | The command failed, for example due to invalid arguments, an unmatched glob, an empty selection, a project TS7 could not open or a provider failure. |

Completed reports go to stdout. **Incomplete coverage** lists checks the core could not perform, including unsupported child interpolations, separately from errors. These issues can occur even with exit 0. Invocation and execution failures go to stderr. See [CLI parity](docs/parity.md#cli-compatibility) for differences from the legacy analyzer.

## Development

The workspace requires Node 26 and pnpm 12.14.0. It uses the public npm registry, exact direct dependency versions, and a 14-day minimum release age for dependency versions. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:discovery
pnpm test:packaging
pnpm test:e2e
```

Root `pnpm test` runs `test:smoke` first, then runs baseline, discovery, packaging, and `test:e2e` in parallel. Smoke commands build automatically. Run one package's smoke tests with `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke` or `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke`. `test:discovery` installs the isolated webcomponents fixture, runs the collector package tests, and then exercises the shared fixture through the built public API. When running `test:packaging` or `test:e2e` independently, build first. Add `test:unit` only when real unit tests exist. The four private packages are not released; `cem-analyzer-ts7` implements the tested discovery engine, `analyzer-core` the tested registry foundation, and the VS Code extension the tested host orchestration described above. The CLI supports the configured-project checks above. The extension has no template providers or runtime-complete VSIX yet. The Oxlint configuration follows Lit's ESLint configuration where supported; see [Formatting and linting](docs/linting.md) for the upstream baseline, rule mapping, and known differences.

Run the serial cold/warm eager/lazy measurements with `node openspec/changes/add-analysis-host-policies/probes/host-policy-performance.mjs --runs=3` after building and installing the webcomponents fixture. See [Performance measurements](docs/performance.md) for the exact command, emitted metrics, environment, and attribution limits.

## Specifications and changes

The architecture document describes the intended system and open questions. OpenSpec tracks proposed changes under `openspec/changes/` and verified behavior under `openspec/specs/`. Use OpenSpec for substantial behavior or architecture changes; small fixes can be handled directly. Do not describe planned features as implemented. The [legacy parity baseline](docs/parity.md) tracks rule and feature coverage, including cases that are still pending.

Run `pnpm exec openspec --help` for the CLI. OpenSpec skills use the shared `.agents/skills/` directory rather than maintaining a complete copy for every agent harness. Add only the minimum harness-specific integration required for compatibility: for example, `.claude/` exists because Claude Code cannot consume `.agents/skills/` directly. Preserve this shared-skill setup when running OpenSpec updates.
