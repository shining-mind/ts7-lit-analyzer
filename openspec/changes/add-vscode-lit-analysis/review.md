# VS Code vertical slice: PR 1 implementation review

Date: 2026-12-13

## Scope and verdict

Reviewed tasks 1.1–3.3: the native-preview compatibility probe, core-owned editor connection, server-program adoption, connection lifecycle, and native project routing. Editor feature delivery and runtime-complete VSIX packaging belong to later PRs and were not treated as omissions here.

**Request changes:** two P2 issues remain. The main implementation follows the proposed ownership boundaries, and the standard validation set passes, but connection readiness is weaker than the compatibility contract and task 3.3 does not yet exercise its required native-routing scenarios.

## Findings

### [P2] A successful handshake does not establish default-project access

`packages/analyzer-core/src/editor.ts:37-41` considers the connection compatible after acquiring and releasing a canonical snapshot. It never calls or validates `snapshot.getDefaultProjectForFile`. `packages/vscode-extension/src/host/native-connection.ts:119-131` then publishes `ready` immediately after this handshake.

Consequently, a sufficiently new SDK whose snapshot transport works but whose project lookup is missing or incompatible is reported as ready. Routing fails only later, contrary to `design.md`'s requirement that runtime compatibility include “a canonical snapshot with project access” and task 3.1's sufficient-version/incompatible-API case.

A minimal runtime reproduction with `API.fromLSPConnection` returning a snapshot that supports only `dispose()` produced:

```text
Connection accepted without default-project API: yes
```

A subsequent `connection.defaultProject('/app.ts')` rejected because the method was absent; cleanup still closed the client once.

The existing incompatible-protocol tests cover a failing snapshot handshake and a failing `connectEditor`, but not this partial API. Extend the readiness boundary to prove project lookup for a host-supplied file, or defer `ready` until the first real association succeeds. Add missing and throwing default-project regressions and verify that no incompatible connection becomes active or leaks its client. Reopen task 3.1 until this case is covered.

### [P2] The checked native-routing task omits required scenarios

Task 3.3 explicitly requires inferred, multiply included, referenced, and multi-root documents, reassociation, and LRU recovery through the server default-project boundary. The current evidence does not cover that combination:

- `packages/vscode-extension/fixtures/native-preview/probe.mjs:64-90` exercises `NativeProjectRouter` only for one configured document in one workspace.
- `packages/vscode-extension/src/test/native-connection.test.ts:184-219` uses a mocked connection. Its workspace check supplies two labels for the same fake project, and its stale-route check replaces the entire connection rather than changing the server's selected project within one connection.
- `packages/analyzer-core/test/editor.test.ts` provides useful configured, inferred, multiply included, referenced, and changed-graph coverage, but substitutes canonical snapshot acquisition with synthetic `createSnapshot` calls. It does not exercise the native-preview router or host LRU boundary.
- Existing real-host multi-project and LRU tests instantiate `SpawnedProjectRouter`, so they preserve the old orchestration contract but cannot establish the new native routing behavior required by the PR 1 exit criteria.

Add native-path coverage for the missing scenarios, including actual workspace identity, a changed default association without relying on a new connection epoch, and eviction/recreation behind the existing `ProjectRouter` boundary. The production router can remain unchanged during PR 1 as designed. Reopen task 3.3 until the listed scenarios have explicit evidence.

## Verified behavior

The implementation otherwise matches the reviewed first-stage requirements:

- The pinned probe records VS Code 1.140.0, native-preview 1.0.2, TypeScript 7.1.0-beta, archive integrity, isolated profiles, an old-SDK negative control, unsaved cross-document updates, and a real same-SDK restart.
- SemVer precedence, rejection before pipe creation for old SDKs, bounded retries, late-connection disposal, repeated shutdown, and stale disconnect handling are implemented and tested.
- Connection epochs isolate repeated native IDs. Project disposal is independent, pending work and readers are drained, and the shared client closes once after project cleanup.
- Supplied programs use their existing project membership, references, resolved modules, and checker. Scope/overlay mutation and replacement-program creation are rejected on that path; unavailable graph evidence does not silently create a substitute program.
- The spawned CLI, registry, standalone discovery, and existing production editor orchestration remain operational.

Checks run during this review:

- `pnpm build` — passed.
- `pnpm typecheck` — passed.
- `pnpm lint` — passed with zero warnings and errors.
- `pnpm format:check` — passed.
- `node --test packages/analyzer-core/test/editor.test.ts` — 7/7 passed.
- Full `pnpm test` — passed, including packaging, standalone discovery/registry coverage, and 28 real Extension Development Host tests. The three established legacy skips remained skipped.
- `pnpm exec openspec validate --all --strict` — 9 items passed.
- `git diff --check` — passed.

## Verification limits

The separate `probe:native-preview` command was not rerun because `NATIVE_PREVIEW_VSIX` was not available in the review environment. Its recorded results and executable fixture were reviewed; the ordinary `pnpm test` host suite does not execute that probe.

No new performance comparison was run. Task 1.1 intentionally keeps timings out of version control, so its baseline measurements were not available as review evidence; the final comparison remains task 6.1.

No implementation files were changed during review.

## Implementation follow-up — 2026-12-13

Reopened tasks 3.1 and 3.3 for the two findings. Both were checked again after the following changes. This section records the implementer's verification and leaves the original review intact.

- **3.1 — Project access before readiness.** The host supplies an open source path on each connection attempt. Core performs an actual default-project lookup and checks its identity before returning a connection. Missing, throwing, empty and malformed lookups reject the handshake. The [core tests](../../../packages/analyzer-core/test/server.test.ts) verify single release of both the snapshot and client. The host test checks the forwarded path, bounded retries and absence of a `ready` event after failed handshakes.
- **3.3 — Native project routing.** The [isolated probe](../../../packages/vscode-extension/fixtures/native-preview/probe.mjs) uses a real two-folder workspace. It compares a multiply included file's route to an independent server query, checks a referenced component's configuration and consumer visibility, and exercises the host association registry with one resident slot. A config edit changes an inferred file's default project without replacing the connection. The old association fails and the new one opens successfully.

`node --test packages/analyzer-core/test/editor.test.ts` passed all 11 tests. The independent project-association probe and two consecutive multi-root `probe:native-preview` runs passed, including the bundled SDK rejection, unsaved binding change and same-SDK restart. See [reproduction and scope](../../../docs/research/2026-12-13-native-preview.md). Production integration remains part of PR 2.

The full `pnpm test` run passed 536 tests, including 28 Extension Development Host tests. Three existing legacy tests were skipped.

## Reviewer verification after fixes — 2026-12-13

**Both findings are resolved. No remaining PR 1 review findings.**

- **Project access before readiness:** `connectEditor` now requires an open editor filename and performs `defaultProject` before returning. `ServerConnection.association` rejects empty or non-string project IDs and invalid current directories. Missing, throwing, empty, and malformed lookups all have regressions that verify snapshot disposal and one client close. `NativeConnection` forwards the filename on every attempt, and the incompatible-protocol test verifies that no `ready` state is published.
- **Native routing coverage:** the executable probe now creates a real two-folder workspace with same-named root configurations, a multiply included file, and a referenced project. It checks the selected route against an independent canonical query, exercises inferred-to-configured reassociation on the same connection, rejects the old association, and uses `ProjectAssociationRegistry` with one resident slot to verify eviction and native-session recovery. The production spawned router remains unchanged as required for this stage.

Independent checks after the fixes:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- `node --test packages/analyzer-core/test/editor.test.ts` — 11/11 passed.
- Full `pnpm test` — passed, including 28 real Extension Development Host tests; the three established legacy skips remained skipped.
- `pnpm exec openspec validate --all --strict` — 9 items passed.
- `git diff --check` — passed.

The separate native-preview probe was still not rerun in this review session because `NATIVE_PREVIEW_VSIX` was unavailable. Resolution of the real-host coverage finding relies on the new executable scenarios and the implementer's recorded two successful probe runs above. No performance comparison was repeated; task 6.1 remains the final performance gate.

## Implementation follow-up after the boundary change

The earlier review refers to the previous `editor.ts` entry point. The [server API](../../../packages/analyzer-core/src/server/connection.ts) now attaches without an open file. The [extension](../../../packages/vscode-extension/src/host/native-connection.ts) performs the open-file lookup before publishing `ready` and closes failed or superseded candidates. The current core regression command is `node --test packages/analyzer-core/test/server.test.ts`. The native-preview probe passed again after this change.

## Reviewer verification of the server-boundary rework — 2026-12-13

**Pass. No new or remaining PR 1 review findings.** This section supersedes the entry-point names and focused-test commands in the earlier sections; the original findings remain as history.

- Core now exposes `connectToServer(pipe)` through `@ts7-lit-analyzer/analyzer-core/server`. Attaching requires neither an editor file nor VS Code state. `ServerConnectionImpl` retains connection epochs, canonical default-project lookup, association revalidation, independent project leases, pending-work draining, and single client shutdown.
- The extension owns file-specific readiness. `NativeConnection.tryConnect` requires a successful open-file lookup, disposes every failed candidate, and rechecks cancellation and SDK currency before publishing the connection. New regressions cover three failed lookups, disposal of all three candidates, and a project lookup that finishes after a same-SDK restart.
- The package export exposes only `connectToServer` at runtime plus its TypeScript contracts. Packaging verification imports the new subpath from the isolated consumer and explicitly rejects the removed `./editor` export and a VS Code dependency in core.
- The proposal design, architecture guides, registry guide, extension guide, and research now describe the revised ownership split consistently. The existing native-routing and supplied-program coverage remains intact.

Checks run against the reworked implementation:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- `node --test packages/analyzer-core/test/server.test.ts` — 11/11 passed.
- Full `pnpm test` — passed, including the isolated package consumer and 30 real Extension Development Host tests; the three established legacy skips remained skipped.
- `pnpm exec openspec validate --all --strict` — 9 items passed.
- `git diff --check` — passed.

The separate native-preview probe was not rerun in this review session because `NATIVE_PREVIEW_VSIX` remained unavailable; the implementation follow-up records another successful run after this rework. No performance comparison was repeated, and task 6.1 remains the final performance gate. No implementation files were changed during review.

# VS Code vertical slice: PR 2 implementation review

Date: 2026-12-14

## Scope and verdict

Reviewed tasks 4.1–4.7 against the working tree based on `6f21ce5`: production native-preview routing, canonical source reconciliation, result publication, diagnostics, property completion/hover/definition, and the new provider fixture. Runtime-complete VSIX packaging and the final performance comparison belong to PR 3 and were not treated as omissions here.

**Request changes:** three P2 issues remain. The main feature path and the ordinary validation suite are in place, but transport-failure recovery and stale-view retention do not meet the accepted orchestration contract, and the named real-server suite does not establish all the synchronization and cancellation evidence claimed by the checked tasks.

## Findings

### [P2] Analysis-path pipe failures leave the broken connection active

Only `NativeProjectRouter.associate` reports a failed native request through `owner.disconnected()` (`packages/vscode-extension/src/host/native-project-router.ts:33-38`). Failures from `openProject`, canonical `sourceText` reads, or template operations follow a different path: `ProjectRunExecutor` sends analysis errors to `RunAcceptance.handleFailure`, while `EditorAnalysisCoordinator.feature` logs feature errors (`packages/vscode-extension/src/host/project-run-executor.ts:45-77`, `packages/vscode-extension/src/host/coordinator.ts:457-471`). Neither path invalidates the active `NativeConnection` or requests reconnection.

Consequently, a pipe failure after successful routing leaves `NativeConnection.current()` returning the same connection and `ServerHost.current()` true. Analysis remains failed until an unrelated initialization or routing error happens; a pending feature on a dead pipe has no local recovery trigger. This does not implement design section 5's requirement to invalidate and retry on pipe failure, independently of a server-initialization event.

Propagate positively identified transport failures from analysis and feature operations to the active connection owner, without misclassifying ordinary analyzer errors as disconnects. Add regressions for a failed `openProject`/canonical read and a pending feature request, then prove bounded same-SDK recovery, rejection of the old result, and disposal of the old client.

### [P2] A failed current server run erases the last known good view

Every server-backed run starts with `await runtime.release()` (`packages/vscode-extension/src/host/server-analysis.ts:173-179`). For a runtime with an accepted server project, `release()` clears `view`, `serverProject`, and `acceptedRun` before the replacement has synchronized or analyzed (`packages/vscode-extension/src/host/project-runtime.ts:45-51`). If synchronization or analysis then fails, `RunAcceptance.handleFailure` records only the error (`packages/vscode-extension/src/host/run-acceptance.ts:109-123`); the previous view is no longer available even as explicitly stale internal state.

This regresses the accepted `Generation and document-version staleness` scenario: a current operation failure must report the failure while retaining the last known good view as stale. The existing regression at `packages/vscode-extension/src/test/coordinator-races.test.ts:312-350` covers only the spawned path, so it does not detect this difference. Preserve the old immutable view for status until a successor is accepted, while continuing to clear user-visible stale diagnostics and reject features. Add the equivalent server-backed delayed-failure regression.

### [P2] The named native suite does not verify the required lag, cancellation, and stale-response scenarios

The `package-testing` delta explicitly requires the named editor suite with the pinned native-preview combination to exercise synchronization lag, cancellation, and stale responses; spawned sessions, mock providers, or a disabled native-preview extension cannot satisfy those checks. The new `test:providers` suite exercises real diagnostics and providers, rapid edits, and restart, but it does not induce canonical-source lag or explicitly cancel a request.

In particular, the restart case wraps a pending hover in `Promise.allSettled` and awaits it without inspecting its value (`packages/vscode-extension/fixtures/native-preview/providers.mjs:228-247`). An obsolete hover returned by the old server would therefore pass as long as a later hover succeeds. The controlled cases in `src/test/server-analysis.test.ts` and the disabled-extension host suite are useful unit/integration evidence, but cannot substitute for the real-server scenarios required by the delta.

Assert that the restart-era hover contributes no result, and add real native-preview coverage for a lagging component and cancellation/stale response. Keep tasks 4.1, 4.2, and 4.6 open until the named suite supplies that evidence or the accepted requirement is intentionally revised through the proposal.

## Verified behavior

The reviewed implementation otherwise covers the principal PR 2 path:

- Production activation uses `NativeProjectRouter`; the nearest-config router remains only in isolated spawned-session tests.
- Canonical reads include tracked consumers, discovered contributors across project references, and restored disk content after close. Mismatched candidates are disposed, retries are bounded and cancellation-aware, and complete document lifetime/version/text checks guard publication.
- Analysis and feature enrichment share the scheduler queue. Multi-file results are rechecked on the final generation rather than relabelled, and cancelled or superseded feature results are rejected by the implementation.
- One owned diagnostic collection preserves URI, UTF-16 ranges, rule IDs, messages, and the core's error severity. The provider suite compares actual CLI output and covers boolean/event errors, BOM, Unicode, CRLF, incomplete coverage, unsupported files, duplicate bindings, inherited documentation, and unopened definition targets.
- The recorded real-host run covers unsaved referenced-project edits, onSave behavior, revert/reopen, restart with fresh associations, close cleanup, and preservation of the temporary user settings.

Checks run during this review:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- Full `pnpm test` — passed, including packaging, standalone discovery/registry coverage, and 39 Extension Development Host tests. The three established legacy tests remained skipped.
- `pnpm exec openspec validate --all --strict` — 8 items passed.
- `git diff --check` — passed.

## Verification limits

`NATIVE_PREVIEW_VSIX` was not available in this review environment, so neither `probe:native-preview` nor `test:providers` was independently rerun. Their executable scenarios and the implementer's recorded successful provider run were reviewed; this section does not independently certify that run. No performance comparison was repeated because the before/after comparison remains task 6.1 in PR 3.

No implementation files were changed during this review; only this report was appended.

## Reviewer verification after PR 2 fixes — 2026-12-14

**Pass. All three PR 2 findings are resolved; no new or remaining PR 2 review findings.**

- **Transport recovery:** `openPipe` now exposes an abort signal tied to the actual socket created for the handshake. `NativeConnection` listens for that signal, invalidates the old epoch immediately, reconnects on the same SDK without waiting for a new initialization event, and bounds repeated losses. `ServerAnalysis.request` and the router classify socket/JSON-RPC transport failures separately from analyzer errors and notify only the still-active owner. Regressions cover open, canonical-read, analysis, and feature failures, repeated disconnects, delayed cleanup, and client disposal.
- **Stale-view retention:** `ProjectRuntime.releaseSession()` disposes the live session without erasing the immutable status view; full `release()` still clears it for eviction and teardown. The delayed server-analysis failure regression verifies the previous view remains available as stale, diagnostics stay cleared, features are rejected, and the failed replacement is disposed.
- **Real race coverage:** `provider-races.ts` is built and executed by `test:providers`. It holds a genuine pre-edit project lease to induce component lag, checks its disposal and retry, uses a real VS Code cancellation token after the checker has produced a hover, and rejects a delayed hover after another edit. `interruptRequest` now inspects both pending responses after an explicit pipe close and a real restart, then verifies a new project identity and fresh results. These are production-provider scenarios with real native snapshots and checker results, not substitute DTOs or mock provider responses.

Checks rerun against the fixes:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- Full `pnpm test` — passed, including packaging, discovery/registry suites, and 46 Extension Development Host tests; the three established legacy tests remained skipped.
- `pnpm exec openspec validate --all --strict` — 8 items passed.
- `git diff --check` — passed.

`NATIVE_PREVIEW_VSIX` remained unavailable, so the reviewer did not independently rerun `probe:native-preview` or the expanded `test:providers`. Resolution of the real-race coverage finding is based on the executable scenarios and the implementer's updated research record; the standard host suite does not execute those native-preview scenarios. No performance comparison was repeated; task 6.1 remains the PR 3 gate. No implementation files were changed during this follow-up.

## PR 2 implementation follow-up — 2026-12-14

The implementation addresses the three findings above. Independent re-review remains open.

1. **Connection loss.** The [pipe adapter](../../../packages/analyzer-core/src/server/pipe.ts) observes the Node socket created in the TS7 handshake's async context. Its close signal reaches the owner even when an outstanding request never settles. The [server analysis path](../../../packages/vscode-extension/src/host/server-analysis.ts) and native router also forward recognized socket and JSON-RPC failures. Ordinary analyzer errors leave the connection active. Only the current connection can trigger recovery. Three automatic reconnects within a minute are allowed before another loss requires a new SDK initialization.
2. **Last successful view.** The runtime releases its native session during replacement and keeps the immutable view for stale status. The [delayed-failure test](../../../packages/vscode-extension/src/test/server-analysis.test.ts) checks that the old view survives, the error is reported, neither project remains live, and stale diagnostics and features stay unavailable. Eviction or shutdown drops the view.
3. **Native integration.** The [TypeScript race scenarios](../../../packages/vscode-extension/src/test/provider-races.ts) run in `test:providers`. They delay a genuine earlier snapshot from the same API pipe, verify that the host releases it and retries, cancel an already computed hover through a VS Code token and deliver another late hover after a referenced component edit. The driver inspects the pending command's results both when closing the API pipe alone and when restarting TypeScript. It verifies recovery on fresh associations and checks that pipe-only recovery needs no SDK event. Only `ExtensionMode.Test` exposes the handles needed to control ordering.

Three consecutive `test:providers` runs passed with VS Code 1.140.0, native-preview 1.0.2 and TypeScript 7.1.0-beta on macOS arm64. Both `probe:native-preview` and `test:providers` passed again in the final checks. See [commands and evidence](../../../docs/research/2026-12-13-native-preview.md). These are development-host results. Installed VSIX verification remains in PR 3.

The full `pnpm test` run passed 555 tests including 46 Extension Development Host tests. Three existing legacy tests were skipped. Build, type checking, lint, formatting, strict OpenSpec validation and `git diff --check` passed. Tasks 4.1, 4.2 and 4.6 were checked again after the native scenarios passed.

# VS Code vertical slice: PR 3 implementation review

Date: 2026-12-14

## Scope and verdict

Reviewed tasks 5.1–6.2 against the working tree based on `636babc`: bundled production packaging, release-artifact verification, independent installed-host execution, integration with the named suites, final issue criteria, and performance comparison.

**Pass. No PR 3 review findings.** The intentional change from a staged `pnpm deploy` closure to one Rolldown bundle is reflected consistently in the proposal, design, delta requirement, tasks, and user documentation. The recorded native-preview and installed-artifact runs cover the remaining #25 behavior. Independent native execution was not available in this review environment, as detailed below.

## Verified implementation

- Rolldown emits one ESM production entry containing the workspace analyzer/discovery code, the pinned TypeScript JavaScript client, and runtime dependencies. Only `vscode` and Node built-ins remain external. The native compiler is not copied into the product; the independently selected SDK supplies it to native-preview.
- The manifest declares `TypeScriptTeam.native-preview`. The packager stages only the entry, license, notices, manifest, and guide; rejects links; checks the staged and extracted contents; and verifies the actual VSIX extension-dependency manifest entry.
- Static and dynamic imports plus CommonJS require forms are parsed and restricted to host externals. Negative cases reject an external TypeScript import, missing vendored `vscode-jsonrpc` attribution, a missing native-preview declaration, and links in the deployment.
- The installed test uses an independent driver outside the repository, installs the exact archive into a temporary extensions directory, copies the fixture and SDK to separate temporary roots, clears Node resolution overrides, and rejects links in the fixture, SDK, and installed extensions. The driver proves both extension paths, the copied SDK, CLI-matched diagnostics, hover, definition, completion, and unsaved diagnostic removal without exposing the development-only testing API.
- Root smoke/preflight ordering preserves the accepted aggregator contract. Packaging and editor suites use independent temporary profiles; the packaging suite includes negative deployment checks and the installed product, while `test:e2e` includes orchestration, the native probe, and production providers. Missing or mismatched native-preview prerequisites fail explicitly.
- The recorded installed run and the reviewed PR 1/2 evidence map to all six #25 acceptance criteria. No blocker is presented as a successful unsupported scenario.

## Independent performance comparison

Ran `pnpm perf template edit large large-edit large-member` serially on the same Node 26.12.1 / macOS arm64 machine, first in a detached clean worktree at the pre-runtime-change base `c835636`, then on the current tree. Both runs passed all semantic and cache assertions.

Request counts were unchanged in every reported operation, transferred bytes did not increase, and source-file counters were stable. Cold/warm medians, variability, and available p95 values did not cross the guide's repeat/investigation thresholds; observed improvements are not treated as guaranteed budgets. Raw timing tables remain in terminal output rather than version control. The temporary baseline worktree was removed after the comparison.

## Checks run during this review

- `pnpm build` — passed as part of the performance command and the root smoke run.
- `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- `pnpm exec openspec validate --all --strict` — 8 items passed.
- `pnpm --filter ts7-lit-extension package:vsix` — passed; the resulting archive contained the expected seven files and one bundled production entry.
- `node --test tests/packaging.test.ts` — the standalone offline consumer passed.
- The `pnpm test` smoke phase passed 78 core, 15 CLI, and 4 workspace tests. The command then stopped at the explicit native-preview preflight because `NATIVE_PREVIEW_VSIX` was unavailable; the parallel baseline, discovery, registry, packaging, and e2e phases did not run in this review.
- `git diff --check` — passed.

## Verification limits

Without `NATIVE_PREVIEW_VSIX`, the reviewer could not independently execute the new `test:vsix` installed case, `test:e2e`, or a complete root `pnpm test`. The final verdict relies on the executable drivers and the implementer's recorded successful native-preview and installed-VSIX runs for those environment-dependent scenarios. This is a verification limitation, not a passing local result for those commands.

No implementation files were changed during this review; only this report was appended.

## Reviewer re-review after the PR 3 rework — 2026-12-14

**Pass. No findings in the substantially reworked PR 3 implementation.** This section supersedes the staging-specific details in the initial PR 3 review; the environment limitation remains.

- **Direct packaging is intact.** The extension now uses `.vscodeignore` and `vsce package --no-dependencies` directly. An independently built default VSIX contained exactly the manifest, VSIX metadata, converted `LICENSE.txt`, README, bundled `dist/index.js`, and `dist/THIRD_PARTY_NOTICES.txt`. The original workspace dependency metadata may remain in the manifest because runtime imports are bundled and dependency traversal is disabled. The new `.npmignore` also keeps development sources and fixtures out of the packed extension.
- **Negative verification remains effective.** The VSIX test successfully rejected an external `typescript/async` import, missing `vscode-jsonrpc` attribution, removal of the native-preview dependency, and a deployment link. It also checked the real extension-dependency entry in `extension.vsixmanifest`. These cases execute against the direct-vsce archive rather than the superseded custom staging helper.
- **CLI independence and parity are now separated correctly.** Extension scripts build only the extension and its dependencies; provider and installed drivers assert the expected diagnostic directly and neither invokes nor reads the CLI. The root `tests/cli-vscode-parity.test.ts` owns the cross-product comparison, retains a caller-owned saved project and structured Problems report, invokes the declared CLI binary on that same project, and checks status, URI, position-base conversion, severity, rule, message, and exact summary output. Root `test:e2e` includes this comparison after the orchestration and native probe phases.
- **Installed isolation remains intact.** The independent driver still proves temporary extension and SDK paths, absence of the testing API, the exact known Problems error, hover, definition, completion, and unsaved correction without any CLI setup. The harness continues to clear Node resolution overrides and reject external links.
- The OpenSpec proposal, design, package-testing delta, VS Code delta, tasks, and guides consistently describe direct packaging and repository-owned parity. Moving the CLI comparison out of the extension does not weaken the overall comparison; it makes the package boundary explicit.

Checks rerun against the reworked tree:

- `pnpm build` and `pnpm --filter ts7-lit-extension package:vsix` — passed; archive contents were independently listed and matched the seven expected files.
- `node --test packages/vscode-extension/.test-dist/packaging/vsix.test.js` — prerequisite and all four corruption checks passed; only the installed subtest failed because `NATIVE_PREVIEW_VSIX` was unavailable. The command is therefore not reported as passing overall.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `node --test tests/packaging.test.ts` — passed.
- `pnpm exec openspec validate --all --strict` — 8 items passed.
- Root `pnpm test` — smoke/build passed with 78 core, 15 CLI, and 4 workspace tests, then stopped at the required native-preview preflight. No complete-suite pass is claimed.
- `git diff --check` — passed.

The performance comparison in the preceding section remains applicable: this rework changes packaging, fixtures, test ownership, and documentation, not analyzer or server runtime code. No duplicate benchmark was run. Independent native-preview, installed-artifact, root parity, and complete-suite execution still require the pinned archive and are not certified by this local re-review; the implementer's recorded successful runs remain the evidence for those scenarios.

No implementation files were changed during this follow-up; only this report was appended.

## PR 3 implementation follow-up — 2026-12-14

After the review, the packaging command was simplified to `vsce package --no-dependencies --out dist`. The [release file list](../../../packages/vscode-extension/.vscodeignore) selects the bundle, notices and license alongside the manifest and guide. There is no staging directory or manifest rewrite. The [archive tests](../../../packages/vscode-extension/test/packaging/vsix.test.ts) check the extracted files and imports, exercise the four broken deployments and install the original archive. The separate npm consumer test checks that the npm package includes declarations and excludes test infrastructure.

The implementer reran `pnpm test` with the pinned Native Preview archive on macOS arm64. All 562 tests passed with three existing legacy skips. The provider and restart checks passed. A separate `package:vsix` followed by `test:installed` verified the final seven-file archive with the original workspace metadata present. The [installed driver](../../../packages/vscode-extension/test/packaging/installed-driver.ts) confirmed CLI diagnostic parity, hover, definition, completion and unsaved correction in an isolated profile. These results supplement the reviewer's findings above.

## PR 3 follow-up — independent extension tests

On 14 December 2026 the [root parity test](../../../tests/cli-vscode-parity.test.ts) took ownership of running the analyzer CLI and comparing its output with the development host's Problems report. The provider and installed drivers each verify the expected error directly. This supersedes the earlier description of the installed driver comparing against CLI output.

The implementer created a temporary workspace containing only discovery, core and the extension, installed dependencies offline with the frozen lockfile and reused the pinned editor download and Lit fixture dependencies. With no `packages/analyzer-cli` directory, `pnpm --filter ts7-lit-extension test:providers` and `pnpm --filter ts7-lit-extension test:vsix` both passed. In the complete workspace, `pnpm test:parity` and `pnpm test` passed, as did a separate installation check of the final VSIX.
