# Design

## Context

The [extension](../../../packages/vscode-extension/src/index.ts) already tracks visible tabs, schedules project runs and bounds resident lazy sessions. [ProjectRuntime](../../../packages/vscode-extension/src/host/project-runtime.ts) sends overlay mutations to spawned sessions, enriches all registrations and materializes types. [RunAcceptance](../../../packages/vscode-extension/src/host/run-acceptance.ts) checks revisions and dirty versions. There are no Lit provider registrations. The [core](../../../packages/analyzer-core/src/template/analysis.ts) already has `analyzeFile`, `completeProperties`, `hoverProperty` and `definitionProperty`.

The [LSP probe](../../../docs/research/2026-11-13-typescript-7-api.md#notification-ordering) observed a stale read when a pipe request followed a document notification. A diagnostic request helped in that experiment. The VS Code extension API does not establish that ordering for us. The [test configuration](../../../packages/vscode-extension/.vscode-test.mjs) currently disables other extensions, and the [packaging test](../../../tests/packaging.test.ts) checks VSIX structure only.

## Goals / Non-Goals

Deliver the four editor features in [#25](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/25) with shared semantics, live cross-document updates and reproducible installed execution. Preserve the existing host scheduler, observable settings, CLI, standalone discovery and project boundaries.

Defer full editor parity, new rules, inferred standalone JavaScript support beyond existing host coverage, editor-wide background indexing, CLI batching, content mappers and LSP middleware transformations. This change targets the desktop Node extension host.

## Decisions

### 1. Prove the selected SDK before relying on the pipe

Start with VS Code `1.140.0`, `TypeScriptTeam.native-preview@1.0.2` and TypeScript `7.1.0-beta`. This is a candidate combination. The inspected extension manifest declares bundled TS `7.0.2`. A workspace dependency alone does not select the server executable.

Use a separate test profile and extensions directory. Install an exact native-preview artifact, record its source and integrity, enable `js/ts.experimental.useTsgo` and set `js/ts.tsdk.path` in that profile to the absolute package directory of the pinned SDK, resolved by the harness. Avoid a checkout-specific path in committed settings. Keep the fixture independent of user workspace choices, trust prompts and global state. Verify the selected SDK in a real host before declaring the combination usable.

| Check                 | Policy                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test environment      | Assert exact VS Code, extension, selected SDK and loaded TS client versions on start and restart. Exercise the bundled stable SDK as a negative control.                                                                                                                                          |
| Runtime minimum       | On every `onLanguageServerInitialized` event, check the selected `TypeScriptSDK.version` against `7.1.0-beta` with strict SemVer precedence. Ignore build metadata. Reject invalid versions and earlier prereleases before calling `initializeAPIConnection`.                                     |
| Runtime compatibility | Require a current SDK, expected extension exports, usable API pipe, successful client negotiation and a canonical snapshot with project access. A later SDK can pass the version check and fail the protocol check. Do not equate exact test pins with a supported runtime range.                 |
| Failure               | Clear stale output, report detected and required versions when available, explain how to enable native-preview and select the SDK with the TypeScript version picker or `js/ts.tsdk.path`. Retry on compatible initialization. Never edit user settings or prompt for trust on the user's behalf. |

Use an explicitly declared, pinned SemVer implementation in the extension if no suitable direct dependency exists. Do not compare strings or use a default prerelease-excluding range. Only the test harness selects an SDK. Production uses the user's selection. When VS Code prevents activation because a declared extension dependency is missing, verify its dependency message and document installation.

A successful command returning a pipe string alone would miss the SDK and restart contract. First prove activation, initialization, a matching program, a changed source in another document and a real restart. On failure retain a minimal, runnable fixture, versions, commands, expected and actual output and the failing API step under project research. Keep the affected criteria open. A spawned server cannot substitute for this evidence.

### 2. Give the connection and each project distinct owners

| Owner                       | Responsibility                                                                                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vscode-extension`          | Activate native-preview, listen for SDK events, validate versions, call `sdk.initializeAPIConnection()`, coordinate reconnection, track tabs, route projects and adapt DTOs to VS Code.                                                  |
| `analyzer-core`             | Expose `connectToServer(pipe)` through the host-independent `./server` subpath. Own one async `API.fromLSPConnection({pipe})` client per initialization, project lookup, snapshot leases and per-project registry and template sessions. |
| `cem-analyzer-ts7/embedded` | Consume the owner's final program for graph discovery, metadata and checked member resolution. Keep server lifecycle, VS Code types and binding policy out of discovery.                                                                 |

Core accepts an existing TS7 API pipe without requiring an open document, SDK object or editor process. The host owns the server lifecycle and input synchronization. The extension selects an open file and asks the connection for its default project before reporting readiness on every attempt. It disposes any failed or superseded connection. Keep SDK objects, native handles and LSP messages out of package root contracts. Use the existing pinned TS client implementation in core and discovery, verify compatibility with the server, and avoid mixing objects from independently loaded TS modules. Only use type imports for the native-preview contract in the host, declaring the dependency if imported directly.

Separate the spawned snapshot preparation path (currently `createSnapshot` in discovery configuration) from adopting a language-server program. Use `getCurrentLanguageServerSnapshot()` without API-driven changes and `getDefaultProjectForFile` on that snapshot. Confirm the association and program again when admitting a run. Reuse an association only within its workspace, canonical project and connection epoch. Delay or fail explicitly when no default project is ready. Remove nearest-config routing from production. Keep the executable association probe.

Pipe-backed context preparation supplies the final program to the existing embedded execution path. Preserve project references and lazy scope admission. If discovery requests additional roots, resolve against the same authoritative program or return incomplete evidence. Never create an alternate program, change the server's root set, replay open/change notifications or invoke spawned overlay APIs on the pipe. Keep standalone and CLI update paths intact. Publish registry, discovery and context together. An evicted project drains its readers and releases only its own leases. Connection disposal drains all project sessions before closing the API client once.

### 3. Prove freshness before publication

Keep `EditorAnalysisCoordinator` as coordinator. Retain the tab tracker, project association registry, LRU residency and serialized scheduler. The bound includes creating and live local project sessions. It does not control the native server's project retention. Replace the spawned overlay broadcast with reconciliation of current tracked inputs across resident projects. Rebuild evicted sessions on demand.

1. Capture the connection epoch, runtime instance and revision, association, cancellation signal and tracked URI set with document lifetimes, versions, dirty flags and text. A reopened URI can reuse a numeric version. Invalidate affected results immediately on edit or close. Preserve `onType` debounce and maximum wait. Under `onSave` defer edits, including provider-triggered analysis, until an eligible open, save or close reconciliation.
2. Acquire the canonical snapshot and the associated program. Check program source text against the captured consumer and contributing open documents, including referenced sources and clean saved versions. Use the same BOM and UTF-16 coordinate convention as core. Missing expected sources, old text or unresolved redirection cannot prove synchronization. Drop closed overlays from the desired set and verify reversion against saved content before using a previously dirty dependency. Background models do not independently schedule analysis.
3. On lag, release the candidate and reacquire a fresh snapshot with bounded cancellation-aware backoff. Coalesce newer work, stop on cancellation or deadline, and surface persistent failure as incomplete or unavailable. A fixed delay, an unchanged consumer version or a current SDK alone cannot establish synchronization.
4. Serialize analysis and feature operations that may enrich the same registry. Reuse the lazy session and shared scope. Avoid unconditional materialization of every registration. For a multi-document run, prepare required enrichment before final publication or revalidate earlier results on the final generation. Adopt only the operation's own enrichment on the same snapshot. Never relabel an old result with a newer generation.
5. Extend `RunAcceptance` to compare the complete captured set and lifetime tokens, including removals and saved documents, against the live tracker. Recheck residency, run revision, association, epoch, current SDK, snapshot, generation and cancellation immediately before publishing diagnostics or returning any feature, including empty responses. Discard rejected requests without clearing a newer result. Retain stale views only for internal status.

Keep the existing shared mutation queue for session changes and disposal. Serialize requests that can enrich the same project through that queue to avoid competing lazy refreshes. Separate sessions per feature or unrestricted parallel `analyzeFile` calls would risk generation conflicts and duplicate work. Independent projects retain their scheduling boundaries.

### 4. Adapt results at the VS Code boundary

Register one owned diagnostic collection and the three language providers once per activation. Match the tracker's file-backed TypeScript, TSX, JavaScript and JSX selectors. Respect project-source admission even for an open dependency. Run checks for tracked eligible inputs, including documents already open on activation. Use a single ownership map for clearing entries on stale state, close, eviction, disconnect or teardown.

Use a stable diagnostic source and the core rule ID as `code`. Preserve message, severity and half-open UTF-16 offsets via the matching document's position mapping. Log incomplete coverage separately with file and range when available. Convert completion items to edits of the property-name prefix only. Use `.` as a trigger and support explicit invocation. Render hover text and documentation as untrusted text. Convert declaration evidence into a definition link using the actual target's line map, including unopened or inherited targets. Recheck freshness after any asynchronous target lookup. Delegate all member selection and type decisions to core.

### 5. Treat every server initialization as a new lifetime

Subscribe once, allowing immediate invocation for an already initialized server. Increment an epoch before awaiting connection setup. On restart, SDK change, pipe failure or shutdown, stop accepting old work immediately, cancel timers and retries, clear owned diagnostics and release project contexts. Guard each awaited initialization step and dispose a late connection. Deduplicate reconnect attempts. Recheck `sdk.isCurrent()` before and after asynchronous work. A lost connection can retry only with a current compatible SDK and bounded backoff, then wait for initialization.

Reassociate tracked documents and schedule initial reconciliation after recovery. Keep provider registrations stable across restarts. On deactivation unsubscribe first, prevent new work, drain owned requests and dispose the connection. Native-preview retains ownership of its language server. Do not log pipe endpoints, source text or unsupported process metrics.

### 6. Verify the installed extension independently

Follow the [VS Code bundling guidance](https://code.visualstudio.com/api/working-with-extensions/bundling-extension). Produce a single desktop ESM entry with Rolldown. Include the workspace packages, the pinned TypeScript JavaScript client, AST and filesystem support, and their runtime dependencies. Preserve only `vscode` and Node built-ins as host externals. Native Preview supplies the server through the selected SDK. Declare `TypeScriptTeam.native-preview` in `extensionDependencies`. Loading a second set of TypeScript JavaScript modules from that SDK could mix incompatible runtime objects.

Use `.vscodeignore` to select release files and run `vsce package --no-dependencies` directly in the extension directory. Exclude `node_modules`, source maps, the platform compiler and development fixtures. The packaging tests extract the archive into a temporary directory, reject links and verify the bundle imports, manifest, third-party notices and licenses. The original workspace dependency metadata is retained in the manifest. The installed entry must load with only host externals.

Run the archive in an isolated installed-extension profile with a separate test driver, clean project and pinned external prerequisites. Confirm the activated extension path belongs to the installation. Do not load the target via `extensionDevelopmentPath` in this test. Clear workspace module lookup overrides and test with the checkout unavailable to runtime resolution. Keep the real development-host suite as a separate test. Preserve independently runnable packaging and editor commands with separate temporary directories for parallel execution.

### 7. Compare diagnostics at the repository boundary

Both extension drivers check the known saved binding directly against its expected error. The development driver can leave its generated project and a structured Problems report in a caller-owned temporary directory. The root [parity test](../../../tests/cli-vscode-parity.test.ts) runs the CLI through its declared binary on that same saved file and configuration. It checks the exit status and compares the file, UTF-16 span, severity, rule and message after converting the position base. Only the root test handles CLI formatting. The root editor suite reuses this provider run. The installed extension suite requires only the extension build, its fixture and the pinned editor prerequisites.

## Risks / Trade-offs

- SDK selection may require consent or the extension may expose a different API → verify the isolated profile first and retain failure evidence.
- Canonical snapshots can lag editor events → validate actual contributing text, bound retries and measure latency on edits.
- Shared client failures can affect several projects → isolate session cleanup, invalidate the whole affected epoch on disconnect and test restart under load.
- pnpm links can resolve only on the build machine → inspect the archive and require real installed execution.

## Migration Plan

Keep one active change through three sequential, independently passing PRs.

1. **Connection and project boundary** (`Part of #25`). Gate runtime changes on the real compatibility probe. Introduce the shared client, program adoption, default routing, restart and ownership. Exercise the new path in isolation. Keep existing production orchestration working until synchronization is integrated.
2. **Editor features** (`Part of #25`). Switch production routing and reconciliation to the verified path together. Verify the four providers, stale-result rejection, cross-document changes and recovery in the development host.
3. **Runtime VSIX** (`Fixes #25`). Verify the deployment closure and installed execution before closing the issue and completing the change.

If a gate fails, retain the previous working behavior, keep #25 open and capture the blocker. No automatic production fallback or user configuration migration is planned.
