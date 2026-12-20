# TypeScript 7 Lit Extension

The extension uses the TypeScript server already running in VS Code. It displays the core's default errors and warnings in **Problems**. A static `<!-- @ts-ignore -->` suppresses findings on the next element subtree. Unsaved edits refresh both severities. Rule settings are currently available through the core API only. It offers completion, hover and Go to Definition for Lit markup. These features cover the [core's supported Lit subset](../../docs/parity.md). CSS language services, fixes and full legacy rule parity remain outside this scope.

Property completion and hover also work when another file in the same project registers the component. The consumer can import only Lit. The registry describes known components and cannot guarantee that registration runs at runtime.

The [provider suite](fixtures/native-preview/providers.mjs) verifies that an uncertain static element or missing expression clears affected property results while another template stays usable. Repair restores diagnostics and hover without reopening the file. Completion after a style body and multiline expression replaces the edited property name and keeps its modifier. Formatting and fix providers remain future work.

## Installed components

The editor [checks declaration-backed bindings](../../docs/component-registry.md#declaration-backed-dependencies) against supported installed JavaScript and optional local manifests. F12 targets the declaring field. With unknown conversion, hover labels the backing property type separately and completion omits conversion-dependent values. A saved dependency rebuild refreshes open consumers even if their declarations stay unchanged. Editing an unbuilt source file referenced by a declaration map does not replace installed configuration.

### Go to Definition through declaration maps

F12 follows the trailing `sourceMappingURL` of a `.d.ts`, `.d.mts` or `.d.cts` file. For example, `appearance` and `.variant` can both select `Base.variant` in `src/base.ts`, with the decorator in the full target range. Editing only the decorator before rebuilding keeps this link if the identifier still maps exactly. Moving the field, losing the map or failing to verify the owner keeps the link in `dist/base.d.ts`. An unmapped JSDoc name also keeps its declaration link.

Only external version 3 maps and local JS or TS sources inside a workspace folder or the declaring package are eligible. The extension searches up to 12 parent directories for the nearest package manifest and checks containment after resolving symlinks. Relative and absolute `sourceRoot` values, local file URLs and percent escapes are supported. Inline maps, embedded source text, remote paths and implementation maps are ignored. The bundled `@jridgewell/sourcemap-codec` exposes exact segments, including duplicates and gaps that a nearest-entry lookup could hide.

Each request considers up to 64 targets for mapping and reads up to 32 files and 8 MiB in total. Individual maps are limited to 1 MiB and 100,000 mapping parts including line breaks. Sources are limited to 2 MiB. A failed or over-budget candidate retains its declaration link.

The extension caches up to 128 verified links per current project view. File-backed editor text takes priority over disk. Navigation checks the live document identity and version, resolved path, file identity, size and timestamps again before delivery. A new view replaces the cache. Misses are retried on the next request. Full texts, map decodes and independent TS7 syntax trees are released after the request. Navigation never adds these sources to the consumer program.

## Setup

1. Install and enable [TypeScript Native Preview](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview). Enable `js/ts.experimental.useTsgo`.
2. Select TypeScript **7.1.0-beta or newer** with the version picker or point `js/ts.tsdk.path` at a compatible TypeScript package directory, for example `/absolute/path/to/node_modules/typescript`. Restart the TypeScript server after changing the SDK.
3. Open a file-backed TypeScript, TSX, JavaScript or JSX tab. Look for `server.ready` in **Output → TypeScript 7 Lit Analyzer**. Source diagnostics use `ts7-lit-analyzer` and preserve the core rule ID. Dependencies and declarations can supply types and navigation targets without receiving template diagnostics.

The extension checks the SDK selected by the running server after every initialization. Native Preview 1.0.2 bundled TypeScript 7.0.2 in our test. Installing a newer package alone does not select it. Even a sufficiently new SDK must support the compatible async API pipe. Your settings remain under your control.

If there are no results, check Output for `server.unavailable`, `project.unavailable` or `analysis.failed`. Check the selected SDK and that the file belongs to a usable TypeScript project. After enabling a missing extension, reload the window. If synchronization repeatedly fails, save the document or restart the TypeScript server. Restart clears old results and reconnects with open tabs. A lost pipe triggers a new connection to the current SDK. After three reconnects within a minute, another loss requires a fresh server initialization. An ordinary analysis failure retains the last successful view only for internal status. Obsolete findings and interactive results remain unavailable. The extension never spawns a replacement server. `analysis.incomplete` and `discovery.incomplete` identify coverage gaps separately from errors in Problems.

## Configuration

| Setting                                       | Default  | Behavior                                                                                                                                   |
| --------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ts7LitAnalyzer.analysis.trigger`             | `onType` | Open, save and close trigger immediate analysis. With `onSave`, typing invalidates old results and defers analysis until the next trigger. |
| `ts7LitAnalyzer.analysis.debounceMs`          | 100      | Wait after the last edit in `onType` mode.                                                                                                 |
| `ts7LitAnalyzer.analysis.maxWaitMs`           | 500      | Bound scheduling delay during continuous typing. Native execution can take longer.                                                         |
| `ts7LitAnalyzer.analysis.maxResidentProjects` | 8        | Limit the extension's resident projects. Native Preview manages its own projects separately.                                               |
| `ts7LitAnalyzer.logging.level`                | `normal` | Choose `normal`, `verbose` or `debug`. Changes take effect without restarting.                                                             |

Typing withdraws obsolete Problems and markup features in projects that may use the edited file. A separate configured project keeps its current results, pending deadlines and interactive features when its program and references establish independence. Shared declarations, registrations and referenced sources can affect a consumer even if it has no direct import. Uncertain membership can trigger a broader refresh.

With `onSave`, an eligible tab open, save or close reconciles all deferred inputs together. A disk event by itself cannot release a deferred edit. Dirty tabs take precedence until saved or discarded.

With `onType`, analysis becomes due when either the trailing debounce expires or the maximum wait from the first edit elapses. If another operation owns the queue, later edits update the pending input without restarting the wait. The next eligible turn uses the latest text. Queueing, project lookup and analysis can add time before Problems updates.

Changing only the intervals preserves current results, active runs and timers already set. The next edit during a wait uses the new debounce. The new maximum wait applies to the next burst.

A current hover, completion or definition request can bring pending `onType` work forward. Requests share the analysis. Cancelling one request discards its reply and lets the shared analysis continue. A stale or already cancelled request leaves the timers alone. Switching to `onSave` with unsaved edits withdraws old results and defers work until an open, save or close. Providers cannot override that deferral.

Normal mode avoids timing, fallback counting and memory sampling. Verbose adds host analysis time, module resolution fallback counts, logical project data and shared Extension Host heap usage. Debug adds scheduling and rejection details. Shared heap measurements cover the whole process. The pinned pipe client lacks the spawned client's transport timing option. See [performance measurements](../../docs/performance.md) for standalone metrics.

### Coverage in Output

At `normal`, `discovery.incomplete` and `analysis.incomplete` summarize component discovery and template issues separately by project and issue code. Each group reports its count when it first appears or changes. Replacing an unresolved import or moving an issue to a different file or range counts as a change even when the count stays the same. When a group clears and all previously affected files were still checked, Output reports `count: 0` and `recovered: true` once.

Closing B while A stays open clears B's Problems. If only B had a missing import and B leaves discovery, Output stays quiet. Reopening unchanged B reports `count: 1` again. If A still imports B, discovery continues to check B's imports while template analysis stops checking B. Reopening B then reports its template gaps again without repeating unchanged discovery counts. When both files had the same gap and only A remains under observation, the count falls from two to one.

Set `ts7LitAnalyzer.logging.level` to `verbose` or `debug` to see `discovery.incomplete.details` and `analysis.incomplete.details` on the next accepted analysis and subsequent changes. These entries can include file paths, source ranges and unresolved module specifiers. Check these details before sharing logs.

Repeated results stay quiet while Problems continues to refresh. If a document version is stale, the whole project's coverage history stays unchanged. Evicting a project or restarting the server resets its history.

If an individual diagnostic has an invalid source range, Problems still shows the other verified findings. `analysis.publicationPartial` reports the number omitted. A partial display leaves project coverage unchanged. When a live file version differs, the extension refreshes tracking under the configured trigger. Debug Output includes the reason and available versions in `analysis.publicationRejected`. Virtual history and diff models cannot replace file-backed diagnostic targets.

## Ownership and freshness

- `NativeConnection` checks the selected SDK and owns the connection lifecycle. `NativeProjectRouter` obtains the default project from TypeScript. The CLI continues to use standalone analysis.
- `EditorAnalysisCoordinator` connects tab tracking, project residency and scheduling. `DocumentTracker` counts split tabs together and excludes background models. `ProjectAssociationRegistry` evicts inactive projects by last use.
- `AnalysisScheduler` serializes analysis and interactive requests. `ServerAnalysis` checks the canonical program against editor text and restored disk content, releasing mismatched snapshots between bounded retries. A resident project keeps one registry as its open consumers change. A new canonical program can reuse verified records and registration facts. A configuration or global change can require fresh discovery. Closing a tab removes its template results while its declarations may still contribute to the project. Eviction, reassociation and connection restart end reuse for the previous owner. Native Preview owns buffer updates.
- `ProjectWatches` listens for source, declaration and JSON file events in the workspace. Resident projects share directory watches for known inputs outside the workspace and in dependencies. A contributing disk change can refresh an unchanged consumer under either trigger. VS Code must deliver the file event. A background model alone never starts analysis.
- On the pinned SDK, a fresh snapshot can still contain the old text of a closed dependency. A retry requests a program update from TypeScript. For a resident project this request uses its native project ID. After repeated mismatches the extension can ask VS Code to load that dependency without showing a tab. VS Code may keep the model loaded. The file stays outside the template scope. The canonical program must still match the expected text or confirm deletion. If retries run out, Output reports `analysis.failed` and affected results stay unavailable. A later relevant change or save retries synchronization.
- `RunAcceptance` checks the connection, project, revision and all possible contributors, including tab lifetime. Consumers are rechecked if another consumer enriched the registry. Cancellation suppresses late replies even when a native request continues.
- `LitProviders` translates shared core results into VS Code objects, owns one diagnostic collection and maps definition ranges using the canonical target text. Opening the target is unnecessary.

## Local verification

From the repository root, [locate or download the pinned darwin-arm64 archive](../../.agents/docs/tooling.md#native-preview-archive). Other platforms need their own verified archive. The first run may download VS Code 1.140.0.

On macOS, editor tests and `pnpm perf editor` hide each isolated VS Code instance at startup. A desktop session is still required, and macOS may briefly switch focus. For a visible run, set `LIT_TEST_SHOW_WINDOW=1`, for example `LIT_TEST_SHOW_WINDOW=1 pnpm test:vscode`.

```sh
pnpm install --frozen-lockfile
pnpm --dir tests/fixtures/legacy install --frozen-lockfile
export NATIVE_PREVIEW_VSIX=/absolute/path/to/native-preview-1.0.2.vsix
pnpm --filter ts7-lit-extension probe:native-preview
pnpm --filter ts7-lit-extension test:providers
```

The probe checks SDK rejection, connection, routing and lifetime directly. The provider suite loads this development extension with Native Preview in isolated profiles, checks the expected binding error in Problems, exercises the editor commands, then verifies edits, lagging snapshots, cancellation, stale replies, pipe loss, restart, revert, save and close. A missing or mismatched archive fails verification.

For a separate functional check of the core batch API, build the workspace, install the frozen dependencies in `tests/fixtures/webcomponents` and run `node packages/vscode-extension/fixtures/native-preview/batch-run.mjs --verify` from the repository root with the same Native Preview prerequisite. The driver opens four consumers in a clean host. It compares ordered results and actual rule passes before and after a single edit. Each path refreshes its own resident project and verifies that the new snapshot retains all four enriched component records. The test cancels one pending batch and supersedes another through a synchronized refresh. Production scheduling and provider adoption remain under [#8](https://github.com/shining-mind/ts7-lit-analyzer/issues/8).

The editor can run work for two different resident registries at once on a shared connection. Mutations and feature enrichment on each registry remain ordered until the underlying request settles. Eviction and session release wait for active work before reusing a slot. A new connection can start while a disconnected coordinator drains. The client supports independent snapshot reads and acquisition in flight. Native execution order and cancellation are outside the extension's control.

After a build, `node packages/vscode-extension/fixtures/native-preview/run.mjs --isolation` checks the shared connection and holds delivery of a completed hover while another project requests features and publishes an edit. Use `--isolation --baseline` on a build with the previous global queue to release the hold on a timer. These controlled delays are separate from `pnpm perf editor`.

After a build, `node packages/vscode-extension/fixtures/native-preview/run.mjs --selective` checks independent and referenced projects under both triggers. It counts analysis starts, synchronization attempts, template checks, accepted publications and Problems withdrawals. Disk changes run with and without a separate snapshot reader. The test waits for Problems before requesting features. To reproduce the earlier behavior, run the same fixture with `--baseline` against a build from before #71.

The extension tests run independently of the analyzer CLI. After a workspace build, `pnpm test:e2e` runs the Mocha orchestration tests, connection probe, [root parity test](../../tests/cli-vscode-parity.test.ts) and selective refresh suite. The parity test runs the provider suite once and compares its Problems report with CLI output on the same saved project.

## Build and verify the installed VSIX

From the repository root with the same archive setting, run the following commands. Building cleans `dist/`, so package after the last build.

```sh
pnpm --filter ts7-lit-extension... build
pnpm --filter ts7-lit-extension package:vsix
pnpm --filter ts7-lit-extension test:installed
```

The default artifact is `packages/vscode-extension/dist/ts7-lit-extension-0.0.0.vsix`. For a custom path, pass `--out /absolute/path/to/extension.vsix` to `package:vsix` and the same path as a positional argument to `test:installed`. Packaging calls `vsce package --no-dependencies` directly in the extension directory. `.vscodeignore` selects the release files. The archive tests use `unzip`. Rolldown bundles the analyzer, discovery, the TypeScript 7 JavaScript client and their runtime dependencies. The VSIX contains the licenses and one JavaScript entry. VS Code supplies `vscode` and Node built-ins. Native Preview provides the server using the selected SDK.

The installed test copies the fixture and SDK into separate temporary directories and installs both extensions into a clean profile. Only an independent driver runs in development mode. It checks the installed paths and selected SDK, checks the exact diagnostic in Problems, exercises hover, definition and completion, and corrects the error without saving. The test removes its profile on exit.

`pnpm test:packaging` after a build verifies offline npm consumers, builds a temporary VSIX, checks rejection of incomplete artifacts and runs the installed test. Root `pnpm test` includes both packaging and editor suites.

### Embedded syntax

The VSIX includes [attributed TextMate injections](syntaxes/NOTICE.md) for `html` and `css` templates in TS, TSX, JS and JSX, including qualified spellings and style bodies. They work before a compatible SDK connects. The lexical match can color unrelated functions with the same spelling and miss renamed imports. It grants no semantic authority. Expressions use the surrounding language.

Run `pnpm test:packaging` after building to check scopes through the pinned editor's token capture command in two isolated profiles, first with the incompatible bundled SDK and then with the selected SDK. To inspect manually, use **Developer: Inspect Editor Tokens and Scopes** on a tag, a CSS property and an interpolation.

### Markup features

Invoke completion inside a start tag for component or native tags, writable properties (`.`), attributes, boolean toggles (`?`), events (`@`), supported literal values and direct child slot names. Assigning an attribute also excludes its toggle on the same element. Static values use proven conversion and safe source edits. A Boolean property tests presence, so `enabled="false"` would enable it. Use `?enabled=${condition}` for dynamic toggling. Textual `draggable` accepts either spelling. Unresolved converters, mixed expressions and unsafe replacements produce no literal edit.

Hover shows the binding syntax, available type and offline documentation. Short string-union aliases have a separate expansion. Go to Definition selects the identifier within its full source declaration. A declaration-backed package can navigate to a declaration file. When a code declaration is unavailable, Go to Definition can select an explicit JSDoc name in `@attr`/`@attribute`, `@prop`/`@property` or `@tag`/`@tagname`. A static named slot points to the direct parent’s `@slot`. Event bindings prefer `@fires`/`@event` and otherwise link to literal names in direct instance dispatches. Multiple matching locations appear together. Free text and type descriptions do not establish targets.

The editor analyzes open consumers together and reuses up to 16 current analyses per session. A changed owner, project view or dependency invalidates obsolete answers. See the [production measurement guide](../../.agents/docs/performance.md#production-editor-consumers).

After building and running `pnpm --filter ts7-lit-extension build:test`, run `node packages/vscode-extension/fixtures/native-preview/run.mjs --markup` for provider results before and after restart. For the editor's focus-dependent suggestion acceptance commands, set `LIT_TEST_SHOW_WINDOW=1` and keep the isolated window focused. Hidden runs report this portion as skipped.

Run the same driver with `--matrix 1` and `--matrix 4` for the functional consumer checks. They exercise interactive enrichment, disk edits, both analysis triggers, eviction and restart. These checks are independent of timing samples.
