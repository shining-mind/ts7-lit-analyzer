# Review: navigate-declaration-maps

Date: 2026-12-20
Specification base: `86ad3fb`
Implementation base: `0a857f6` plus the reviewed working-tree artifacts
Issue: [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62)
Stage: specification and implementation review

## Overall verdict

**No blocking findings remain in the reviewed specifications or implementation.** The proposal, design, tasks and four capability deltas cover the Go to Definition portion of #62 and preserve the completed metadata-recovery contract. The implementation follows those requirements, and the focused suites, full workspace suite, real Native Preview host and installed VSIX checks pass on the reviewed working tree. Performance measurements were not repeated, so this review makes no before/after timing claim.

## Correctness and target authority

- Mapping starts from the existing validated declaration link and exact generated identifier, rather than inferring a binding or searching replacement text. This preserves the current target selection in `packages/analyzer-core/src/template/markup-definition.ts:92-148` and the origin/range handling in `packages/vscode-extension/src/host/providers.ts:208-268`.
- The requirements distinguish a verified source location from installed runtime metadata. An unbuilt alias cannot acquire a binding through a map, while an unchanged field can still provide a useful navigation target. This matches #62 and the completed recovery change.
- Inherited fields, re-exports, constructor intersections, aliases, methods, named documentation and multiple targets have explicit scenarios. Fallback is per target; direct source and dispatch links remain intact, final locations are deduplicated, and an unmapped gap or ambiguous owner cannot be replaced by a nearby segment or equal spelling.
- The isolated syntax operation returns only serializable spans and cannot add source files to the consumer program, create a dependency project, alter registry evidence or manufacture semantic references. Cancellation, disposal and final request-ownership checks apply to both mapped and fallback responses.

## Performance, safety and invalidation

- Reads are local, on demand and bounded by explicit per-file, aggregate and decoded-mapping limits. Remote resources, virtual schemes, escaping links and excessive inputs retain the declaration without opening documents, crawling projects or executing package code.
- Repeated targets share work within a request; the persistent cache is bounded, scoped to the server lifetime and keyed by canonical declaration and validated navigation inputs. The scenarios cover unsaved buffers, repeated versions, virtual documents, replacement, redirection, removal, previous misses, eviction and restart.
- Tasks 1.2, 1.3 and 4.3 require before/after cold and warm measurements with reads, bytes, parsing, native operations, project counts and cleanup. Ordinary analysis remains free of navigation instrumentation and map-only changes do not trigger discovery.

## Legacy comparison

The pinned legacy plugin translates the analyzer's existing node or range directly into a TypeScript definition in `.upstream/lit-analyzer/packages/ts-lit-plugin/src/ts-lit-plugin/translate/translate-definition.ts:6-47`; it has no separate declaration-map verification step. The proposed mapped navigation is an enhancement over that direct-target behavior, with the canonical declaration retained as the compatibility fallback. It does not change legacy binding or diagnostic policy.

## Validation

- `pnpm exec openspec validate navigate-declaration-maps --strict` — passed.
- Compared all four deltas with issue #62, the accepted `vscode-lit-analysis`, `component-registry`, `editor-host-orchestration` and `package-testing` requirements, the completed metadata-recovery change, current provider/core boundaries and the pinned legacy definition path.

## Implementation review

No merge blockers or follow-up findings were identified in the reviewed diff.

- `packages/vscode-extension/src/host/declaration-map.ts:25-37` accepts only a single trailing declaration-map directive. At `:46-119` it validates the external version 3 map, bounds decoded structure, requires the exact generated segment and resolves local roots and sources without nearest-segment guesses.
- `packages/vscode-extension/src/host/navigation-files.ts:55-75` checks permitted roots before and after symlink resolution and requires regular files. Reads use no-follow handles, file identity and size checks, live file-backed buffers, UTF-8 validation and explicit file-count, byte and mapping budgets.
- `packages/analyzer-core/src/server/locations.ts:106-155` uses one independent TS7 source-file lease per original source, compares owner, member kind, documentation tag, canonical spans and exact mapped offsets, and disposes the lease on every exit. It returns only serializable spans and does not add the source to the consumer program.
- `packages/vscode-extension/src/host/declaration-navigation.ts:66-215` preserves per-target fallback, ordering and deduplication. It shares map/source work, batches syntax checks by physical source, bounds the per-view cache and revalidates declaration, map, source, live buffer and request ownership before delivery.
- `packages/vscode-extension/src/host/providers.ts:95-132` executes the final navigation closure only after the existing ownership and document-version checks. Direct source and event-dispatch targets retain their established path.
- The compiler-fixture, core, unit and real-host cases cover linked and copied packages, inherited fields, re-exports, constructor intersections, aliases, toggles, accessors, methods, JSDoc, partial mapping success, stale and unbuilt edits, artifact removal, cancellation, eviction/restart and installed VSIX behavior. The documentation matches the implemented limits and the distinction between navigation and installed binding evidence.

## Implementation validation

Passed on the reviewed working tree:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` (10 items).
- `node --test packages/analyzer-core/test/server.test.ts tests/declaration-metadata.test.mjs` — 71 tests passed, including real compiler-emitted linked/copied maps, owner/kind mismatches, cancellation, disposal and unchanged program membership.
- Full `pnpm test` with the checksum-verified pinned Native Preview archive — all smoke, baseline, discovery, registry, packaging and e2e suites passed. This included the new `Declaration maps` and `Navigation delivery` suites, real mapped links, CLI parity, stale-origin and restart checks, and the installed VSIX with its bundled codec and notices. The legacy baseline retained its established skips.

Performance benchmarks were not repeated; no runtime timing conclusion is claimed. Only this review artifact was edited by the reviewer.
