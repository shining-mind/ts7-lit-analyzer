# Review: verify-ts7-poc-performance

- Date: 2026-12-14
- Base: `4eed3350da1848fbe8a72ace040de729157109bf`
- Issues: #26 and the eight acceptance scenarios in #2

## Verdict

No findings. The implementation matches the approved change: it adds acceptance evidence and opt-in measurements without changing production analysis, CLI behavior, editor runtime contracts, or the default nine performance scenarios.

## Requirement coverage

- **Independent registrations:** `provider-fixture.mjs` gives decorator, direct `customElements.define`, and `HTMLElementTagNameMap` registrations distinct tags and consumers without a manifest. `providers.mjs` checks the actual Problems entries, including the valid numeric control, and `cli-vscode-parity.test.ts` independently compares file, UTF-16 range, severity, rule, and message with the built CLI.
- **References, edits, and cancellation:** the real editor suite checks the saved referenced binding, definition, unsaved type changes, revert, stale-result suppression, cancellation, disconnection, restart, and recovery. The CLI has no cancellation token and the documentation does not claim native in-flight cancellation.
- **API boundaries:** `project-references.test.ts` verifies a project-owned remote type node against a locally constructed keyword node that fails the `RemoteNode` check. It also retains the declared-symbol `any` anomaly and the location-based alternative across snapshots.
- **CLI measurements:** minimal and full configurations select the same file and require identical diagnostics and exit status. Fresh-process latency is separate from counters and memory. The comparison harness preserves paths and compiler configuration while varying helper contents and alternating execution order.
- **Editor measurements:** the benchmark uses the real pinned host, checks the selected SDK and response contents, separates launch/open/first-Problems intervals, primes warm operations, and includes debounce in edit-to-fresh-Problems latency.
- **Statistics and attribution:** raw samples, revision/environment, medians, MAD, and pooled nearest-rank p95 are emitted. Instrumented runs are isolated by PID and transport. Unsupported server/native observations remain `null`; shared Extension Host memory is labelled rather than attributed to one project.
- **Documentation:** commands, attribution limits, reproducible blockers, preliminary local budgets, and remaining parity limitations are explicit. No baseline file or CI performance gate was added.

## Independent verification

| Check                                                                                                                                                                  | Result                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`                                                                                                                                                           | Passed                                                                                                                  |
| `pnpm typecheck`                                                                                                                                                       | Passed                                                                                                                  |
| `pnpm lint`                                                                                                                                                            | Passed; 0 warnings and errors                                                                                           |
| `pnpm format:check`                                                                                                                                                    | Passed                                                                                                                  |
| `pnpm test:smoke`                                                                                                                                                      | Passed; 78 core, 15 CLI, and 8 workspace/performance tests                                                              |
| `node --test packages/cem-analyzer-ts7/test/project-references.test.ts packages/cem-analyzer-ts7/test/cancellation.test.ts packages/analyzer-core/test/server.test.ts` | Passed; 23 tests                                                                                                        |
| `pnpm exec openspec validate --all --strict`                                                                                                                           | Passed; 9 items                                                                                                         |
| `pnpm perf cli cli-scope memory`                                                                                                                                       | Passed; both CLI configurations produced the expected result, counters were reported, and every owned TS7 child exited  |
| `pnpm perf cli-compare`                                                                                                                                                | Passed for all four workloads with legacy CLI 2.0.3 / TypeScript 5.2.2 and TS7                                          |
| `pnpm perf`                                                                                                                                                            | Passed for all nine existing scenarios; observed values stayed within the preliminary review thresholds recorded in #26 |
| Missing-editor-prerequisite check                                                                                                                                      | `node tests/performance/run.mjs editor` explicitly rejected the missing `NATIVE_PREVIEW_VSIX`                           |

The review run reproduced CLI medians of approximately 201 ms for two roots and 2337 ms for the full legacy fixture. The legacy comparison likewise reproduced faster TS7 minimal runs and substantially slower full/one-import runs. These are correctness and reproducibility observations for this working tree, not new baselines.

## Verification boundary

`NATIVE_PREVIEW_VSIX` was unset in the review environment. Therefore this review did not independently rerun `pnpm test:parity`, `pnpm test:e2e`, `pnpm test:packaging`, `pnpm perf editor`, or root `pnpm test`. The recorded successful editor and full-suite runs in the #26 implementation comment remain the evidence for those paths; they are not presented here as locally repeated checks.
