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

The `analyzer-core` package implements a tested, host-independent component registry foundation over the engine's records: framework-neutral CEM-composed contracts adopted from the engine, tag and declaration-identity lookups, attribute alias resolution, inheritance references, per-capability completeness, snapshot-scoped views, and a single-project registry session sharing one TS7 checker between embedded discovery and direct binding checks (see [component registry](docs/component-registry.md)). It also implements canonical Lit template extraction, virtual HTML and CSS with bidirectional UTF-16 mappings, immutable per-template caching, and a `TemplateAnalysisSession` for host-selected open project files. The session checks Lit markup, declarations, proven attribute conversions and binding values. It provides host-neutral [markup completion, hover and definition](packages/analyzer-core/README.md#markup-queries). In canonical static HTML a complete element name may come from a canonical Lit `literal` with no substitutions, directly or through one same-file `const`. Other possible static values keep the document uncertain. See the [core guide](packages/analyzer-core/README.md#template-languages-and-documents) for tag overrides, style extraction and edit limits.

The [VS Code extension](packages/vscode-extension/README.md) connects to TypeScript Native Preview and uses the selected SDK (minimum `7.1.0-beta`). It highlights HTML and CSS templates, checks bindings and styles, and provides completion, hover and definition. It also maps color picker edits back to embedded styles and supplements standalone CSS and SCSS with documented shadow parts. The [development host tests](docs/research/2026-12-13-native-preview.md) verify unsaved component edits, save-driven analysis, server restart and recovery. The extension rejects stale results. A cancelled request can still run on the native server. The [installed VSIX test](packages/vscode-extension/README.md#build-and-verify-the-installed-vsix) verifies syntax scopes, diagnostics and provider results in isolated profiles.

Without CLI overrides or configured settings, the CLI and VS Code use the default [core rule policy](packages/analyzer-core/README.md#rule-policy). Both show warnings and errors. See [#26](https://github.com/shining-mind/ts7-lit-analyzer/issues/26) for cross-host evidence, limitations and preliminary performance budgets.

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

Directory scans include project-owned JS and TS sources, including JSX, TSX, CommonJS and ES module extensions. They include dotfiles and hidden directories but skip `node_modules` and version control directories. Explicit glob patterns follow Node.js matching rules. Declaration files and dependency sources can supply component types. Selecting either explicitly as a template input fails the run. Overlapping inputs are checked once. By default, the CLI submits the selected files in sorted order as one project batch. Imported, unselected sources can provide metadata without contributing template findings or increasing the checked file count. A failed batch emits no partial report.

| Exit | Meaning                                                                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Analysis stayed within policy or was explicitly disabled without coverage enforcement.                                                               |
| `1`  | Errors, exceeded warning budget or requested failure on incomplete or disabled analysis.                                                             |
| `2`  | The command failed, for example due to invalid arguments, an unmatched glob, an empty selection, a project TS7 could not open or a provider failure. |

For declaration-backed dependencies, the CLI uses the [same metadata evidence](docs/component-registry.md#declaration-backed-dependencies) as the editor. A confirmed name can lack a usable inbound converter. Such checks appear under incomplete coverage. They do not add dependency templates to the selection or suppress independent errors.

See the [CLI migration guide](packages/analyzer-cli/README.md) for tsconfig settings, custom HTML data and CI policies. Completed reports go to stdout unless redirected with `--out-file`. **Incomplete coverage** lists checks the core could not perform, including unresolved expression types, separately from errors and warnings. Warning-only runs exit 0 by default. These issues can occur even with exit 0. Invocation and execution failures go to stderr. See [CLI parity](docs/parity.md#cli-compatibility) for differences from the legacy analyzer.

## Development

The workspace requires Node 26 and pnpm 12.14.0. It uses the public npm registry, exact direct dependency versions, and a 14-day minimum release age for dependency versions. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
export NATIVE_PREVIEW_VSIX=/absolute/path/to/native-preview-1.0.2.vsix
pnpm test
pnpm test:discovery
pnpm test:packaging
pnpm test:e2e
```

The full suite, `test:packaging` and `test:e2e` require a desktop session, `unzip` and the [pinned Native Preview archive for macOS arm64](.agents/docs/tooling.md#native-preview-archive). Root `pnpm test` runs `test:smoke` and prepares shared test prerequisites before running baseline, discovery, registry, packaging and editor suites in parallel. Smoke commands build automatically. Run one package's smoke tests with `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke` or `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke`. `test:discovery` installs the isolated webcomponents fixture, runs the collector package tests, and then exercises the shared fixture through the built public API. When running `test:packaging` or `test:e2e` independently, build first. Add `test:unit` only when real unit tests exist. The four private packages are not released; `cem-analyzer-ts7` implements the tested discovery engine, `analyzer-core` the tested registry foundation, and the VS Code extension the tested host orchestration described above. The CLI supports the configured-project checks above. `test:e2e` includes the [native-preview probe and provider suite](packages/vscode-extension/README.md#local-verification) and the [CLI and VS Code parity check](tests/cli-vscode-parity.test.ts). Run `pnpm test:parity` after a build to compare both products on one saved project with the same Native Preview prerequisite. The Oxlint configuration follows Lit's ESLint configuration where supported; see [Formatting and linting](docs/linting.md) for the upstream baseline, rule mapping, and known differences.

For manual editor checks, use [the acceptance workspace](docs/editor-acceptance.md). The [editor performance report](docs/research/2026-12-21-performance-report.md) provides the public Material Web comparison, work counters and reproduction commands. Run `pnpm perf editor-typing` for the pinned typing and completion budgets.

Run `pnpm perf:setup` once, then `pnpm perf` for the nine core and parser scenarios. Use `pnpm perf:compare --base main template edit large` for a paired comparison against local changes, or add `--head <ref>` to compare committed revisions. Use `pnpm perf cli cli-scope memory editor` for the additional host and memory checks with the same Native Preview prerequisite. Use `pnpm perf cli-compare` to compare the two CLI implementations. See the [local performance instructions](.agents/docs/performance.md) for individual commands, metrics and attribution limits.

## Specifications and changes

The architecture document describes the intended system and open questions. OpenSpec tracks proposed changes under `openspec/changes/` and verified behavior under `openspec/specs/`. Use OpenSpec for substantial behavior or architecture changes; small fixes can be handled directly. Do not describe planned features as implemented. The [legacy parity baseline](docs/parity.md) tracks rule and feature coverage, including cases that are still pending.

Run `pnpm exec openspec --help` for the CLI. OpenSpec skills use the shared `.agents/skills/` directory rather than maintaining a complete copy for every agent harness. Add only the minimum harness-specific integration required for compatibility: for example, `.claude/` exists because Claude Code cannot consume `.agents/skills/` directly. Preserve this shared-skill setup when running OpenSpec updates.
