# Review: distinguish-coverage-scope-loss

Date: 2026-12-20
Base: `86ad3fb` plus the reviewed working-tree artifacts
Issue: [#72](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/72)
Stage: specification and implementation review

## Overall verdict

**No blocking findings remain in the reviewed specifications or implementation.** The proposal, design, tasks and three capability deltas cover the acceptance criteria in #72 and are consistent with the accepted discovery, registry and editor-publication contracts. The implementation follows those requirements, and the focused suites, full workspace suite and real Native Preview host checks pass on the reviewed working tree. Performance measurements were skipped at the user's direction, so this review makes no before/after timing claim.

## Correctness and coverage

- The discovery delta ties observed importers to the scoped graph that supplies unresolved-import issues, including clean importers and transitive dependencies that remain reachable. This addresses the current graph mismatch in `packages/cem-analyzer-ts7/src/session/session.ts:1164-1183`, where issues come from `state.graph` while assembly may use `indexGraph`.
- The registry delta requires observation evidence and issues to commit together, preserves old views, and isolates independent consumers of one native program. These requirements match the existing immutable-view boundary in `packages/analyzer-core/src/registry.ts:24-64`.
- The editor delta distinguishes owners from displayed diagnostic locations, keeps discovery and template histories separate, and handles silent disappearance, unchanged reopen, shared issue codes, simultaneous repair and scope loss, and missing evidence without claiming recovery.
- Restricting history updates to fully accepted publications is compatible with the existing final-generation batch check in `packages/vscode-extension/src/host/server-analysis.ts:74-95` and publication gate at `:203-238`. The scenarios explicitly cover rejected, cancelled, stale, failed and partially displayed work.
- The required regression cases address the current unconditional disappearing-group recovery in `packages/vscode-extension/src/host/coverage.ts:59-62` without weakening the existing order-independent signatures, range-change reporting or independent Problems cleanup.

## Performance, privacy and security

- Observation must reuse the existing scoped graph without extra resolution requests, graph expansion or timing dependence. The design also requires immutable per-graph identities and avoids constructing an additional membership index on every publication when no group disappears.
- Tasks 1.1 and 4.2 require paired before/after measurements for `lazy`, `large`, `large-edit` and `editor`, with measurements kept outside Git. Task 2.1 separately checks unchanged resolution calls with timing enabled and disabled.
- Normal Output remains free of per-issue paths, ranges and module specifiers. Detailed logging is limited to current accepted evidence; departed issues cannot leak through verbose output. The design adds no filesystem probing, user-code execution, native-object exposure or new dependency.

## Legacy comparison

The pinned `.upstream/lit-analyzer` checkout contains no corresponding coverage/recovery Output implementation. The reviewed behavior is therefore a correction to the current TS7 reporting behavior described by #72, not a newly introduced legacy deviation. Existing diagnostic and discovery semantics remain unchanged by the proposal.

## Validation

- `pnpm exec openspec validate distinguish-coverage-scope-loss --strict` — passed.
- Compared all three deltas with the accepted `ts7-component-discovery`, `component-registry` and `editor-host-orchestration` specifications, issue #72, the current publication/discovery code and the pinned legacy checkout.

## Implementation review

No merge blockers or follow-up findings were identified in the reviewed diff.

- `packages/cem-analyzer-ts7/src/session/session.ts:1184-1188` derives the optional evidence from `state.graph.modules`, the same scoped graph that supplies unresolved issues, freezes the collection and reuses it across enrichment without new resolution requests.
- `packages/analyzer-core/src/registry.ts:30-64` forwards the evidence with the matching view. The discovery and server tests cover clean importers, indexed but unreachable files, transitive retention, final-edge removal, repair, timing modes, retained views, rejected refresh and independent owners of one program.
- `packages/vscode-extension/src/host/coverage.ts:19-30` keeps owners outside the displayed issue signature. At `:79-92` it constructs observation membership only when a group disappears and reports recovery only when every previous owner is present in current discovery or template evidence. Missing evidence therefore remains silent.
- `packages/vscode-extension/src/host/server-analysis.ts:231-237` passes the final accepted view and complete accepted result list through the existing publication boundary. Rejected, cancelled, failed, stale and partially displayed work cannot advance either history.
- The unit and real-host regressions cover independent and still-imported B, clean and unchanged reopen, shared codes, differing issue locations, simultaneous repair and scope loss, actual discovery and template repairs, detail privacy, eviction and restart. The README and registry documentation match the implemented behavior.

## Implementation validation

Passed on the reviewed working tree:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` (10 items).
- `node --test packages/cem-analyzer-ts7/test/supplied.test.ts packages/analyzer-core/test/server.test.ts` — 36 tests passed.
- `pnpm test:e2e` with the checksum-verified pinned Native Preview archive — passed, including `Coverage close, reopen, eviction, live logging, restart and repairs passed`.
- Full `pnpm test` with the same pinned archive — all smoke, baseline, discovery, registry, packaging and e2e suites passed. The legacy baseline retained its three established skips.

Performance benchmarks and paired timing comparisons were not run because the user explicitly made them optional. Code inspection confirmed that the implementation adds no native resolution or timing request and defers the additional observation `Set` until a disappearing group needs it; no runtime performance conclusion is claimed. Only this review artifact was edited by the reviewer.
