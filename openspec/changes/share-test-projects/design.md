## Context

The [runner migration](../migrate-tests-to-vitest/design.md) gives each package its own selection. The [verified prototype](verification.md) generates sources and offers several sizes. The [inventory](../../../docs/research/2026-12-24-reference-workspace.md) identifies duplicated setup and hidden dependencies on the pinned historical project. The next phase replaces the prototype with readable source files.

## Goals / Non-Goals

Contributors can inspect a representative case, reproduce it through either host and measure the same work. Keep deterministic work checks separate from timing. Preserve clean installed consumers, native host protocols, existing CLI behavior and historical reproduction. Product fixes, general performance classification and CI have their own issue scope.

## Decisions

### Persistent projects and focused cases

Keep only `reference/` and optional `legacy/` under `tests/fixtures/`. The first owns current application and library sources. The second keeps the pinned historical harness, attribution and historical comparison inputs. Allow dependencies in one direction only. An explicit historical run may exercise the built product. Current workflows must never require the historical directory, even as a source of inputs, configuration or generation tools.

Exercise the [deletion check](../../../docs/research/2026-12-24-reference-workspace.md#the-historical-directory-must-be-removable) before installation in a disposable checkout. A directory with missing dependencies is an inadequate control because source reads and automatic setup can still succeed. Use a directly pinned input for HTML data regeneration and preserve its license. Keep the original CLI input and minimal/full historical scope comparison separately reproducible. Give current scope and binding tests independent controls with the same diagnostic guarantees.

Put unit tests beside their modules, keep real sessions in integration and verify public imports in native processes. Exclude test files from production builds. Every confirmed bug gets a primary unit or integration test at the first incorrect decision. The reference workspace demonstrates a user-visible example. A damaged installation or invalid configuration can use an isolated variant.

Use `createTestProject` for focused cases. Write the four package layouts from the [inventory](../../../docs/research/2026-12-24-reference-workspace.md#four-focused-package-layouts) inside temporary roots. Preserve real symlink resolution and canonical identities. A persistent package collection would duplicate setup and invite accidental cross-test resolution. Compile reusable TypeScript helpers before direct Node or native host execution.

### Package ownership and VS Code fixture migration

Packages own test selection, test code and host-specific helpers. No package checks in a separate test application, workspace or dependency tree under any name. Product scenarios use the shared reference workspace, with writable copies for mutations. Focused cases describe minimal inputs alongside the test and materialize them with the shared builder. Clean installation tests still exercise isolated consumers outside the checkout.

The extension's `fixtures/` tree mixes projects, scenario programs and host infrastructure. The inventory covers 43 tracked files. Split them by responsibility before removing the directory.

| Current group                                    | Destination and migration                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smoke/` (2 files)                               | No tracked caller was found. Check launch configurations, scripts and manual instructions again. Preserve any unique assertion in the owning suite and remove the sample and empty settings.                                                                                                                                                                      |
| `orchestration/` (9 files)                       | Create a temporary multi-root workspace before launching Vitest in the real Extension Development Host. Pass its path to the integration launcher. Keep folder names, settings, the `app` reference to `lib`, the independent configured `second` project and `inferred` files without a tsconfig.                                                                |
| `native-preview/` (32 files)                     | Put extension-only provider and lifecycle scenarios in `packages/vscode-extension/e2e/`. Put SDK and archive checks, profile setup, installation, launch and reusable editor operations in `packages/vscode-extension/test/helpers/`. Use the reference project for app examples and the builder for special inputs.                                              |
| Shared responsibilities within `native-preview/` | Place CLI and editor comparisons in root `tests/` with host drivers under `tests/editor/`. Place performance selection, workload definitions and reporting in `tests/performance/`. Keep editor-only operations reusable by both. Split dual-purpose programs such as startup verification and timing so package E2E never requires a CLI build or benchmark run. |

Separate temporary filesystem setup and disposal from the Vitest callback. Vitest registers disposal with the test. A standalone launcher owns the root from setup until the host exits and disposes it on setup failure, launch failure and normal or failed completion. Keep the existing path guards. The host needs an actual workspace before the first test loads, so an in-test hook alone is too late.

Trace package scripts, the native test configuration, direct Node entry points, emitted helper paths, workspace consumers, benchmark imports and manual commands together. Verify the same scenarios run in the same selection, including the real API connection and installed VSIX. Exclude all relocated test code and data from shipped artifacts. Keep the historical folder optional throughout.

### A runnable shopping application

Use a nested pnpm workspace with pinned Lit and Material Web. Keep source files openable after dependency setup and library build. Provide a local Vite preview with deterministic data and an F5 path from the extension checkout. Avoid machine-specific settings. A generated application hides examples from navigation and review.

Catalog and Offers share a card, UI package, mixins, directives, models and utilities through public exports. Exercise direct Material imports alongside wrappers. Include source and compiled dependencies, declaration maps, CEM, inherited configuration and references. Keep one source layout under `apps/` and `packages/`. Keep deliberate findings in separate Playground projects or an isolated mutation. Materialize installed dependency layouts through setup helpers. Preserve the existing two-error to one-error Catalog check by applying its inputs to a copy. Measure the registered type and consumer diagnostics at both states.

### Editable copies and dependency boundaries

Copy the same source and pinned inputs into independent writable workspaces. Recreate local package links within each copy. Preserve the offline preparation command, empty-destination guard and explicit unrelated graph sizing for the dedicated scale control. A single default graph makes manual runs, automation and comparisons agree without a user-selected size profile.

An app-local counter change reaches two Catalog consumers and leaves Offers alone. A shared card edit reaches both apps. Keep a separate Playground project with an explicit input set that excludes that card and confirm its independence through actual graph membership. Compare incremental and fresh results. Preserve independent evidence for a held hover, duplicate watcher notifications, accepted analyses, checks and delays.

Workspace tests own saved CLI and real editor comparisons. The extension must remain independently testable. Reuse actions and expected results across functional and timed checks. Freeze one driver and reference input for both comparison sides. Run setup, mutation, assertions and instrumented observations outside the measured CLI interval.

## Risks / Trade-offs

- Native file watchers can delay, duplicate or combine notifications. Keep controlled notification replay and external replacement separate. Neither an exact OS event count nor a fixed sleep establishes correctness.
- A workspace link can leak source paths into a compiled-only consumer. Inspect membership and test installed copies, broken maps and declaration fallback independently.
- Open product issues may affect valid examples. Record the unresolved behavior and activate the intended check with the fix. Keep existing failure expectations strict.

## Migration plan

Keep the generated prototype usable until the source workspace reproduces its results. Move focused layouts and dependency lookups before retiring old fixture installs. Verify installed products and current workloads without the historical directory, then reproduce historical evidence separately. If a replacement loses evidence, retain its original driver until the specific check is restored. The [task list](tasks.md) separates historical completions from outstanding work.
