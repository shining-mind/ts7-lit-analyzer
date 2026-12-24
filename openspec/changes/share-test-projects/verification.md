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

The first `pnpm test` run passed 1,288 of 1,289 Vitest cases and all 188 extension-host Mocha cases. The [existing CSS synchronization timeout](../migrate-tests-to-vitest/verification.md#local-verification-and-remaining-failure) also reproduced in isolation. The provider fixture now prepares the two CSS project directories separately and renames each into place before launching VS Code. This separates creation from the first observed edit on macOS, following the selective and consumer probes. Two consecutive focused runs passed with the original timeout and completion assertions. This evidence does not establish a general fix for synchronization.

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
- A real host used the reference launch configuration's extension and folder arguments with the pinned SDK. Completion and hover worked on the inline inherited alias. Go to Definition reached the base field from the attribute and the component class from the renamed import. The launch was automated without a physical F5 keystroke. A local browser exercised Catalog selection, Offers selection and dialog open/close, and Playground attribute presence.
- A first filesystem observation could invalidate the independent control. The shared-card replay now establishes observation of the closed file before measuring the typed change, like the counter replay. One repeat timed out while synchronous CLI launches overlapped pending editor work. The replay now waits for both consumers to accept the edit before launching fresh CLI processes. Three consecutive checks agreed with the CLI while Playground retained its revision and received no check. Controlled counter replacement and separate atomic delivery passed for both graph sizes.
- [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99) remains open. Four new cases marked `FIXME #99` failed with constant options and passed with equivalent inline literals in a disposable copy. Eager and lazy discovery lost the alias, strict CLI reported incomplete attributes and the editor omitted the inherited completion. Only those new expectations are skipped. The inline controls and the uncertain override with genuinely unknown options remain active. Focused registry, reference, CLI and real editor checks passed after marking them.

### Measurement checks and remaining gaps

The source launchers supersede the intermediate helper compilation in task 5.2. The pinned `tsx` loader resolves relative `.js` specifiers to TypeScript. The extension host loads its own drivers in process. There is no helper output directory. The product builds, genuine library artifacts, Mocha suite and native probe have separate build requirements.

Template and eager discovery retained their first-operation request and source-transfer counts. Lazy discovery, both Catalog states and CLI scope completed. The new Catalog loads a different graph, so its elapsed time cannot isolate a launcher change. Two alternating template pairs using separate builds of the same workspace checked execution only. The previous revision has a different lockfile. A cross-revision comparison still needs compatible dependencies.

The editor counter, discovery, batch cancellation, mapped declarations and consumer checks ran. Typing remains a blocker for tasks 5.11 and 6.4. The original JavaScript and migrated TypeScript drivers each recorded 97 work entries and failed the same first budget check at `inferred0` with two resolution checks where zero were expected. Both reused all 180 project edges. Some deletion work and transport totals varied. The budget remains unchanged.

In the checkout containing historical sources, the [manual baseline commands and restoration instructions](../../../docs/parity.md#reproducible-baseline) produced four passing historical comparisons and 162 passing upstream cases with three existing upstream skips. Historical CLI measurements remain opt-in.

## Consolidated reference layout

The checked-in workspace has a single `apps/` and `packages/` hierarchy. The editor examples have separate TypeScript projects under `apps/playground/`. The helper creates installed packages and the Popover link under `node_modules/@demo/`. The Rules configuration uses `noEmit` to avoid writing JavaScript beside the sources.

The frozen setup, solution typecheck and offline-copy test passed. The real host verified both Search sizes, including optional registration of `x-price-filter` after adding the `price-filter.js` import and removal after deleting it. The CLI and editor agreed on diagnostics. Headless navigation, declaration fallback, installed dependency edits and link updates remained covered. Both graph sizes produced identical edit work apart from the expected 250 additional members.

The six optional modules each register a filter matching their filename. The copy test checks all six filenames and tags. Catalog now uses `selection-preview.ts` and `selection-total.ts`. Rules uses `apply-button.ts` and `reset-button.ts`. After renaming the files, the focused CLI test, five Catalog benchmark runs, installed VSIX reload, independent copies and both sizes of the CLI and editor comparison passed. The Rules driver edits and restores the Apply label while checking configuration lookups.
