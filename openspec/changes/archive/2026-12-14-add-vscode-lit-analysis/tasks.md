# Tasks

Keep one change open across three sequential PRs. Merge each before starting the next. Repeat local checks on each PR and remeasure affected runtime paths against its own base.

## 1. PR 1 — Prove native-preview compatibility before runtime changes

- [x] 1.1 Before runtime edits, run `pnpm perf template edit large large-edit large-member` and record the comparison inputs for the final report. Keep timings out of version control.
- [x] 1.2 Add an isolated Extension Development Host profile for VS Code 1.140.0 and native-preview 1.0.2. Pin the extension artifact, verify integrity, select TypeScript 7.1.0-beta via the profile's `js/ts.tsdk.path` and document the local command and prerequisites.
- [x] 1.3 Prove the exact selected SDK, `onLanguageServerInitialized`, `initializeAPIConnection`, async `API.fromLSPConnection`, canonical snapshot access and default-project lookup in the real host. Verify an unsaved cross-document type change and repeat the version and pipe checks after a real restart.
- [x] 1.4 Record actual versions, platform, commands and observed results in project research. If any prerequisite fails, preserve a minimal reproduction, mark the blocked criteria and stop dependent work without substituting a spawned client.

## 2. PR 1 — Establish the shared project boundary

- [x] 2.1 Add the host-independent `analyzer-core/server` entry point for pipe ownership, default-project lookup, project session creation and shutdown. Keep native objects private and verify the CLI and standalone discovery still work without an editor.
- [x] 2.2 Separate spawned snapshot construction from embedded adoption of the final server program. Cover scoped sources, project references, dependency declarations, changed graph membership and unavailable expansion without writing server state.
- [x] 2.3 Test snapshot identity, cancellation, competing generations, eviction with active leases, overlapping disposal and repeated IDs after reconnect. Verify disposing one project leaves another operational and the owner closes the API exactly once.
- [x] 2.4 Document the client, project and discovery ownership boundaries and the unchanged standalone path in the architecture and registry guides.

## 3. PR 1 — Connect the editor lifecycle

- [x] 3.1 Check the active SDK before every connection using SemVer precedence. Test missing and malformed versions, `7.0.2`, `7.1.0-alpha`, `7.1.0-beta`, build metadata, stable and later versions, and a sufficient version with an incompatible API. Verify rejection occurs before pipe creation for old versions. Check an open file’s default project in the host before publishing readiness and release failed or superseded connections.
- [x] 3.2 Implement one initialization subscription, connection invalidation, bounded reconnect and awaited cleanup. Exercise delayed initialization, disconnect, same-SDK restart, downgrade and recovery. Verify duplicate listeners and orphan clients cannot survive.
- [x] 3.3 Implement and exercise server default-project routing behind the existing association boundary. Exercise inferred, multiply included, referenced and multi-root documents, reassociation and LRU recovery. Retain the independent project-association probe.

**PR 1 exit criteria** — Use `Part of #25`. Prove the pipe, routing, reconnect and resource ownership in a real host, preserving existing orchestration, CLI and standalone tests. Keep the existing editor behavior operational until synchronized feature delivery is ready.

## 4. PR 2 — Synchronize documents and deliver editor results

- [x] 4.1 Switch production routing to the shared connection and reconcile canonical source text against the tracked inputs. Test a lagging component, rapid edits, clean version changes, close and reopen with reused versions, saved content, discarded edits, split tabs and background models. Verify bounded retries and failure reporting.
- [x] 4.2 Serialize enrichment and publication per project. Test rejected late results, stale empty sets, delayed failures, feature cancellation, the final generation across several consumers, both trigger modes and normal-mode instrumentation inactivity.
- [x] 4.3 Update extension setup and troubleshooting guidance for SDK selection, the minimum version, connection failure, restart and existing analysis settings. Verify no user setting is rewritten.
- [x] 4.4 Publish and clear owned diagnostics from shared core results. Check the expected saved binding in Problems. Compare the real CLI and VS Code results by file, range, rule, severity and message in the root parity test. Cover boolean and event errors, incomplete coverage, unsupported files, BOM, Unicode and CRLF.
- [x] 4.5 Register completion, hover and definition. Exercise the VS Code provider commands on a partial property, duplicate bindings, documentation, inherited and unopened targets, unrelated positions and unknown components. Verify edit ranges and canonical target positions.
- [x] 4.6 In the real host, change only the component's unsaved property type and assert the unchanged consumer's diagnostics and hover change and recover on revert. Restart during analysis and a feature request, then verify fresh providers and diagnostics without reopening files.
- [x] 4.7 Update supported-feature documentation and parity evidence with the verified commands, expected results and remaining limitations.

**PR 2 exit criteria** — Use `Part of #25`. Require four working features on the shared server, fresh unsaved cross-document results and restart coverage in the real development host.

## 5. PR 3 — Ship a self-contained extension artifact

- [x] 5.1 Declare native-preview as an extension dependency. Bundle production JavaScript with Rolldown, including the pinned TS7 client. Exclude the native compiler, reject links and verify the packaged entry. Add negative tests for an external npm import, a missing license and a missing dependency declaration.
- [x] 5.2 Install the VSIX in a clean profile outside workspace resolution. Use an independent test driver to verify the installed extension path, real connection, four features and diagnostic removal independently of any CLI build. Document how to reproduce this separately from development-host execution.
- [x] 5.3 Integrate both checks with the named local packaging and editor suites. Include the root parity test in `test:e2e` and keep extension tests independent of the CLI. Verify isolated temporary directories and failure on missing integration prerequisites.

## 6. PR 3 — Verify the complete change

- [x] 6.1 Repeat the same performance scenarios and compare timings, variability and transport counters. Investigate sustained regressions and report any measurement gaps.
- [x] 6.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm exec openspec validate --all --strict`. Check each #25 criterion against the actual host and installed artifact before claiming success.

**PR 3 exit criteria** — Use `Fixes #25` only once the installed VSIX and all preceding acceptance criteria pass. Sync and archive the complete change after verification and review.
