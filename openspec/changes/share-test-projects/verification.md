# Reference project verification

The starting point is `740eeed` with package-owned Vitest suites. This change keeps the four workspace suite commands and the existing native test hosts. No analyzer, CLI or extension runtime behavior changes.

## Selection and fixtures

- The six package unit files appear once under the owning module or helper. Discovery's package contract and real timing session now appear in integration. The standalone unit run passed 45 cases. Production output inspection found no test files.
- The builder checks use TypeScript to reject invalid configuration and conflicting registrations. Separate roots preserve invalid metadata verbatim. The cleanup and path checks cover failed setup, traversal and a symlink to a second project.
- Generator checks cover an occupied destination, incompatible arguments, copied dependencies, project references, a declaration map and Material Web. Separate generation runs compiled the default, large and stress profiles and verified 250, 2,000 and 10,000 Search modules respectively.
- The CLI check and five `cli-catalog` samples verified both saved states with new processes. The template driver and two alternating pairs against HEAD also completed. Two pairs verify execution only.

## Editor observations

The [reproduction guide](../../../tests/README.md#choose-a-fixture) distinguishes controlled change notifications from external file replacements. The controlled replay holds a real computed hover, checks the response after invalidation and verifies current Problems and navigation. Duplicate notifications for the settled input must leave its revision unchanged. Timing data distinguishes the deliberate hold, provider waiting and execution, and each scheduled analysis. A retry without a queued event has no recorded queue wait.

During development, a first external replacement sometimes produced no observed event before the deadline. In other runs a workspace creation event caused both unchanged Search consumers to be checked as well as the two Catalog consumers. The workspace-level structural notification lacks the containing directory available on the narrower subscription. The extension conservatively invalidates residents in that case. These observations motivate [#103](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/103). They do not establish the cause of the original bulk-update delay.

After establishing observation of the closed declaration, both the controlled replay and the separate `LIT_CATALOG_ATOMIC=1` run passed on small and standard. Each burst produced one accepted analysis covering the two Catalog consumers. Both retained their document versions. Search retained its revision and the pending number hover was discarded. The final string hover, definition and exact CLI and editor findings agreed. OS delivery can still vary.

## Local checks

The first `pnpm test` run passed 1,288 of 1,289 Vitest cases and all 188 extension-host Mocha cases. The [existing CSS synchronization timeout](../migrate-tests-to-vitest/verification.md#earlier-verification-with-mocha) also reproduced in isolation. The provider fixture now prepares the two CSS project directories separately and renames each into place before launching VS Code. This separates creation from the first observed edit on macOS, following the selective and consumer probes. Two consecutive focused runs passed with the original timeout and completion assertions. This evidence does not establish a general fix for synchronization.

The repeat `pnpm test` run passed all 1,289 Vitest cases, all 188 extension-host Mocha cases and the native scenarios, including the CSS case, offline CLI installation and the installed VSIX. The standard Catalog run cancelled an earlier attempt before checking any files and accepted the next one. This illustrates why the replay counts accepted analyses and records every attempt.

The package-only Catalog E2E and four manual historical comparisons passed. Build, typecheck, lint, formatting, strict OpenSpec validation and production output inspection passed. The hidden editor host omits focus-dependent suggestion acceptance.

## Checked-in workspace and direct TypeScript launchers

The [reference shop](../../../tests/fixtures/reference/README.md) replaces the generated prototype. The [suite map](../../../tests/README.md) records ownership of the old extension fixtures. Only the reference and optional historical workspaces remain. Run the following in a disposable checkout with the historical directory absent before installation. Use the [Native Preview prerequisites](../../../packages/vscode-extension/README.md#native-preview-archive) for desktop runs.

```sh
pnpm install --frozen-lockfile
pnpm test:unit
pnpm build
pnpm fixtures:reference
pnpm --dir tests/fixtures/reference typecheck
node tests/generate-html-data.mjs
pnpm test:integration
pnpm --filter ts7-lit-extension test:e2e
pnpm test:e2e
LIT_CATALOG_ATOMIC=1 node --import tsx/esm tests/editor/editor-project.ts
pnpm perf template eager lazy cli-catalog cli-scope
pnpm perf editor-typing
```

- The clean copy had no historical project, generated webcomponents tree or extension fixture directory. Frozen install, the 45 unit cases without package outputs, product builds, reference setup and HTML data regeneration succeeded. The generated data retained its content and attribution. The generator location changed.
- Before adding the explicit #99 cases, the workspace integration run passed 1,199 cases. Root E2E passed 34 CLI cases, eight extension packaging cases, 188 Mocha cases, the native editor scenarios and eight workspace packaging and consistency cases. The installed VSIX and offline CLI ran separately from source. The hidden host omits the existing focus-dependent suggestion check. No command restored the historical project.
- The initial host check used the reference launch configuration's extension and folder arguments with an explicit SDK path in the test profile. Completion and hover worked on the inline inherited alias. Go to Definition reached the base field from the attribute and the component class from the renamed import. The launch was automated without a physical F5 keystroke. A local browser exercised Catalog selection, Offers selection and dialog open/close, and Playground attribute presence.
- A first filesystem observation could invalidate the independent control. The shared-card replay now establishes observation of the closed file before measuring the typed change, like the counter replay. One repeat timed out while synchronous CLI launches overlapped pending editor work. The replay now waits for both consumers to accept the edit before launching fresh CLI processes. Three consecutive checks agreed with the CLI while Playground retained its revision and received no check. Controlled counter replacement and separate atomic delivery passed for both graph sizes.
- [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99) remains open. Four new cases marked `FIXME #99` failed with constant options and passed with equivalent inline literals in a disposable copy. Eager and lazy discovery lost the alias, strict CLI reported incomplete attributes and the editor omitted the inherited completion. Only those new expectations are skipped. The inline controls and the uncertain override with genuinely unknown options remain active. Focused registry, reference, CLI and real editor checks passed after marking them.

### Measurement checks and remaining gaps

The source launchers supersede the intermediate helper compilation in task 5.2. The pinned `tsx` loader resolves relative `.js` specifiers to TypeScript. The extension host loads its own drivers in process. There is no helper output directory. Only the product packages and real fixture libraries require builds. The [Vitest migration](../migrate-tests-to-vitest/verification.md#real-editor-migration-for-38) supersedes the earlier Mocha commands.

Template and eager discovery retained their first-operation request and source-transfer counts. Lazy discovery, both Catalog states and CLI scope completed. The new Catalog loads a different graph, so its elapsed time cannot isolate a launcher change. Two alternating template pairs using separate builds of the same workspace checked execution only. The previous revision has a different lockfile. The later paired runner checks the installed product graph separately from changes to the test tooling.

The editor counter, discovery, batch cancellation, mapped declarations and consumer checks ran. At this stage the typing failure held up verification for tasks 5.11 and 6.4. The original JavaScript and migrated TypeScript drivers each recorded 97 work entries and failed the same first budget check at `inferred0` with two resolution checks where zero were expected. Both reused all 180 project edges. Some deletion work and transport totals varied. The budget remains unchanged.

In the checkout containing historical sources, the [manual baseline commands and restoration instructions](../../../docs/parity.md#reproducible-baseline) produced four passing historical comparisons and 162 passing upstream cases with three existing upstream skips. Historical CLI measurements remain opt-in.

## Consolidated reference layout

The checked-in workspace has a single `apps/` and `packages/` hierarchy. The editor examples have separate TypeScript projects under `apps/playground/`. The helper creates installed packages and the Popover link under `node_modules/@demo/`. The Rules configuration uses `noEmit` to avoid writing JavaScript beside the sources.

The frozen setup, solution typecheck and offline-copy test passed. The real host verified both Search sizes, including optional registration of `x-price-filter` after adding the `price-filter.js` import and removal after deleting it. The CLI and editor agreed on diagnostics. Headless navigation, declaration fallback, installed dependency edits and link updates remained covered. Both graph sizes produced identical edit work apart from the expected 250 additional members.

The six optional modules each register a filter matching their filename. The copy test checks all six filenames and tags. Catalog now uses `selection-preview.ts` and `selection-total.ts`. Rules uses `apply-button.ts` and `reset-button.ts`. After renaming the files, the focused CLI test, five Catalog benchmark runs, installed VSIX reload, independent copies and both sizes of the CLI and editor comparison passed. The Rules driver edits and restores the Apply label while checking configuration lookups.

## Reference coverage audit for #38

The [scenario inventory](../../../tests/fixtures/reference/README.md#find-a-regression) maps application sources to the focused and product tests. The direct host uses the real inline attribute, completion and mapped navigation. The shared host compares saved diagnostics against the built CLI on the same strict project. Bindings, markup and decorator options yielded seven, eleven and three findings respectively, including the UTF-16 slot range. Three directive gaps appeared in Output with no Problems. The quantity setter accepted numbers and strings, rejected a Boolean and showed only the getter type on hover (#100). The icon array and generic list remain reproducible (#105 and #107). These checks record current gaps without fixing product behavior.

The extra visible-window run passed suggestion acceptance, including automatic insertion, binding names and values. Reproduce after the normal desktop prerequisites with `LIT_TEST_SHOW_WINDOW=1 pnpm --filter ts7-lit-extension test:e2e -t 'markup editing'`. Let the test window keep focus.

The historical workflow now has five passing checks and one intentional inline SVG comparison skip. The active historical control still checks the HTML sibling and the active TS7 rule test checks the misspelled SVG child. The separate pinned upstream suite passed 162 checks with its three existing skips.

### Repeated resolution during typing

The instrumented typing workload reproduced the two extra module resolutions on a semantic edit. A temporary trace at the native Program lookup in a disposable copy showed `lit` and `typing-elements` from the consumer. Both calls came through `StartupDocumentation.load`, `collectManifestDocumentation` and `directRuntimeImports`. The [refresh decision](../../../packages/analyzer-core/src/server/connection.ts) excludes shared transitions from route reuse. The [manifest collector](../../../packages/cem-analyzer-ts7/src/recovery/manifest-documentation.ts) resolves the direct imports before comparing the previous route. The discovery graph retained all 180 edges.

The old and new drivers agree on this failure. Leave the zero-resolution bound intact. Any product fix must independently prove that the imported packages, resolution inputs, conditions, overlays and metadata observations remain current. Shared transitions alone do not prove this. Use `pnpm perf editor-typing` with the pinned editor prerequisites to check the existing contract. The trace is diagnostic evidence only and does not contribute timing samples.

### Functional run without historical files

A new worktree at `aa70a7b` omitted `tests/fixtures/legacy/` before the first frozen install. Only the pinned VS Code application cache was copied. The full `pnpm test` command built the products and ran 123 test files. All 1,500 active checks passed, with the four known #99 cases skipped. This includes the installed CLI and VSIX, all 188 real host integration cases and the saved input comparisons. The hidden host did not exercise focus-dependent commands. The separate visible run above covers them.

On a fresh checkout `pnpm typecheck` before the first build failed to find package declarations. After the aggregate build, workspace and reference type checking, lint, formatting and byte-identical HTML data regeneration passed. The Vite preview accepted selection in Catalog and Offers, opening and closing the Material dialog and toggling the Playground attribute in a headless browser. No current command recreated the historical directory or emitted a test build. The remaining work at this point was to compare the original drivers with the new performance suite.

### Final checks for tasks 5.11 and 6.4

The [performance verification](../unify-performance-scenarios/verification.md) compares the original entry points at `28dedc6` with the current registry. The original CLI inputs remain available only in the manual `legacy-cli-compare` study. Current checks use the reference workspace or isolated temporary projects. The [fixture ownership map](../../../tests/README.md) records the destination of the former extension fixtures.

The historical directory stayed absent through frozen install, product builds, package and workspace checks, installed products, reference preparation, regeneration and the single and paired performance runs. The extension-host inventory still has 188 cases. All 62 unit tests ran with the four product output directories absent and no resolution aliases. A temporary workspace unit test appeared exactly once in a local JUnit report. After removing the temporary case, the final aggregate passed 1,542 active cases across 134 files. Four existing cases explicitly refer to [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99).

No additional skips were needed. The measurement commands report the base-reproducible [typing failure](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/119) and exit unsuccessfully. Removing the historical workspace neither causes nor suppresses that failure. Both modes select the same 23 current scenarios and omit the historical comparison. The repeated disk notification case and readiness checks are documented in the performance verification.

## Review of fixture coverage at `c149b73`

- The original aggregate at `28dedc6` started a separate host for each metadata variant. The reviewed suite ran one paired layout. The workspace consistency suite now verifies both fresh single-root layouts and both orders of the two-folder layout. The same tags occur in each project. Each mutation rechecks the other consumer's completion, diagnostics and local declaration target against its own dependency tree.
- The reference launch is new in this branch. In an empty profile without the previous absolute SDK override, the original configuration activated the analyzer but produced no inherited completion. Native Preview needs a profile selection to use this workspace SDK on first launch. The checked-in task now provisions a dedicated profile from the reference's relative SDK setting. The test resolves the launch configuration against an isolated root and opens the physical reference and extension directories. Only the pinned Native Preview is installed. Opening the consumer triggers activation. The host verifies `action-label` completion and hover, mapped definitions for `label` and `ShopAction`, and the active SDK's version and real path. This exercises the configuration through test-electron with automated workspace trust. It does not automate the F5 keystroke or the trust prompt.
- The original installed fixture had linked packages. The reviewed builder gave the consumer and barrel the same lexical lookup. The new link assertion failed on that builder. The restored layout links the barrel and gives it its own dependency link. The test checks the first matching module path from each importer, the shared real file, one canonical registry record, and the renamed consumer export. The five focused discovery and registry files passed with the two existing [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99) skips.

## Reference launch recheck at `a6e7698`

The two profiles observed on disk belonged to separate invocations. Process arguments in a clean run showed the installation CLI using its temporary profile and the editor receiving only the F5 user-data directory. Both used the same isolated extensions directory. The launch code already discarded the installer's profile. The regression now checks the combined editor flags, including the flag returned by installation. A second real run after that assertion verified the same argument split, selected SDK, inherited completion, hover and mapped definitions.
