# VS Code host

`vscode-extension` connects Lit analysis to the VS Code editor lifecycle.

**Which project and document state should be analyzed, when should analysis run and is the result still current?**

## Native Preview and project ownership

- Native Preview owns the TypeScript server and selects the default project for each JS or TS document. Use core's server connection. On disconnect, retire work tied to the old connection and verify project ownership again before resuming. Release subscriptions and project leases on eviction or shutdown.
- Let core resolve the [project rule profile and template tags](../../openspec/specs/vscode-lit-analysis/spec.md#requirement-rule-profile-from-the-owning-project). Keep triggers, debounce, maximum wait, resident project limits and logging in extension settings. Preserve [diagnostic parity](../../.agents/docs/architecture.md#preserve-correctness) with the CLI.

## Scheduling and invalidation

- **Limit invalidation and repeated work to results that may depend on a change.** Track unsaved edits and disk changes across project references. Withdraw affected results promptly. Preserve diagnostics, pending deadlines and running work in [demonstrably independent projects](../../openspec/specs/editor-host-orchestration/spec.md#requirement-selective-reconciliation-across-residents). If dependencies are uncertain, reconcile them before reuse.
- Coalesce bursts of disk notifications per project, including repeated events for one file version. Preserve the maximum wait and serialize mutations of each registry. An eligible request can bring pending `onType` work forward. Never bypass an `onSave` deferral or cancel shared analysis when one request is cancelled.
- Restore the active document without requiring a keystroke. Avoid loading dormant tabs solely for analysis.

## Result validity

**Recheck ownership immediately before publishing diagnostics or returning a provider result.** Core verifies the semantic snapshot and registry generation. The host must also verify the connection and project revision. Check the lifetime and version of every contributing document. A reopened document can reuse a URI and version. An unchanged consumer can depend on a newly edited file.

Reject superseded results, including late failures and cleanup that could clear newer diagnostics or alter accepted coverage. Recheck after asynchronous reads and respect cancellation, even when the answer is empty.

## Providers and presentation

- Own grammars, provider registration, trigger handling and conversion of original UTF-16 offsets to VS Code ranges. Preserve diagnostic identity, severity and message in Problems. Report incomplete coverage separately in Output.
- Use core's candidates, replacement ranges, signatures and definition targets. Check the current caret and prefix before retrying automatic completion. Keep documentation untrusted. During [startup](../../openspec/specs/vscode-lit-analysis/spec.md#requirement-initial-manifest-documentation), provisional names and descriptions cannot establish binding validity, types, diagnostics or navigation.

## Standalone stylesheets

For [standalone CSS and SCSS](../../openspec/specs/editor-host-orchestration/spec.md#requirement-configured-project-for-standalone-stylesheets), request the nearest configured project inside the workspace folder only for an explicit custom-element receiver. A `var()` query may use available metadata without opening a project or enriching components. Never open a hidden TS tab or add a stylesheet to the TS program.

## Entry points and limits

- VS Code loads `dist/index.js` from the extension manifest. Keep `activate`, `deactivate` and the returned `ExtensionApi` in `src/index.ts`. Keep test hooks confined to test mode.
- Use `@ts7-lit-analyzer/analyzer-core` and its `./server` export. Do not spawn a separate compiler, import discovery or the CLI, or reproduce template parsing, binding decisions or shared features in a provider.

## Current exceptions

- [BD-5](../../docs/known-deviations.md#bd-5-cold-only-template-admission-lives-in-the-vs-code-host) and [BD-10](../../docs/known-deviations.md#bd-10-the-host-recognizes-lit-completion-prefixes) cover startup and completion heuristics. They may schedule a wait or retry. Only a current core result can supply an answer.
- [BD-11](../../docs/known-deviations.md#bd-11-the-host-resolves-declaration-maps) covers mapped navigation. Keep local file access and live buffer checks in the host. Preserve each verified declaration link if its source mapping cannot be confirmed.

## Required checks

From the workspace root, follow the [editor setup](README.md#local-verification). Use `pnpm --filter ts7-lit-extension test:integration` for `src/test/**/*.test.ts` and `pnpm test:e2e` for product and cross-host behavior. Import the real `vscode` API in integration tests. Vitest runs serially in one editor process. Restore files, close editors and dispose listeners and coordinators even if assertions fail.

Register product scenarios in `test/e2e/` or `test/packaging/`. Keep editor drivers in `e2e/` and reusable setup in `test/helpers/`. Use the [isolation matrix](../../tests/README.md#real-vs-code-runs) to preserve cold starts, SDK selection, profile settings and reload boundaries. Validate both orders and the unchanged project when sharing one editor across independent roots. Recheck a failing selection and full discovery after Vitest or VS Code upgrades.

Verify the SDK selected by Native Preview in a real Extension Development Host. Exercise restored tabs, immediate and warm requests, edits and cancellation when affected. After building, focus on the installed VSIX with `pnpm --filter ts7-lit-extension test:vsix` for distribution changes. For runtime changes compare [editor measurements](../../.agents/docs/performance.md#optional-host-and-memory-scenarios) before and after. Use [editor-typing](../../.agents/docs/performance.md#typing-and-completion) for interactive edits and completion latency.

For invalidation changes, replay a burst of file replacements while a provider request is pending. Check an affected consumer and an independent project. Compare analysis starts, cancellations and files checked. Measure provider waiting time separately from execution time.
