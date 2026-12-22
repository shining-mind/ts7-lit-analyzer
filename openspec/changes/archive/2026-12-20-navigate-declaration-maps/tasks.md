# Tasks

[Issue #62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62) builds on the [completed recovery change](../archive/2026-12-17-recover-declaration-metadata/tasks.md). Only the orchestrator runs performance measurements, serially without other builds or tests.

## 1. Establish the baseline

- [x] 1.1 Extend the declaration metadata fixture with opt-in compiler-emitted maps, a separate source tree, linked and copied packages and a declaration-only control. Verify the emitted map directives, actual mappings, installed aliases, canonical targets and consumer inputs before changing runtime code.
- [x] 1.2 Provide a reproducible local measurement driver for cold analysis and first and repeated F12 with several dependencies and shared consumers. Verify the baseline link ranges, counters and project counts. Document the command and keep timings out of Git.
- [x] 1.3 Before runtime edits the orchestrator records the starting SHA, runs the driver from 1.2 and `pnpm perf template large editor`, checks results and retains terminal output for comparison.

## 2. Verify declaration targets

- [x] 2.1 Check independent TS7 syntax parsing on the existing Native Preview connection and expose a narrow core server operation returning verified spans. Test class, field, accessor, method, documentation and mismatched owner cases, cancellation, disposal and failures. Confirm unchanged program membership, checker, references and registry view.
- [x] 2.2 Resolve local declaration map directives and exact generated segments. Test non-adjacent maps, multiple sources, relative and absolute roots, URL escapes, CRLF and non-BMP columns. Check malformed, unmapped, conflicting, remote, oversized and escaping inputs against explicit resource limits. Verify no remote fetch, code execution or dependency crawl.
- [x] 2.3 Integrate per-target mapping into the existing definition provider. Assert full target and selection, preserved origin, ordering, deduplication and fallback for tags, inherited fields, aliases, toggles, accessors, methods, documentation and event targets. Test partial mapping success and unchanged direct-source definitions.

## 3. Keep links current

- [x] 3.1 Bound cached navigation evidence and document its invalidation policy. Test shared warm targets, changed and previously missing maps or sources, redirection, unsaved edits, close and reopen, repeated versions and a virtual document sharing the same path.
- [x] 3.2 Exercise cancellation, late input replacement, consumer edits, eviction and restart during reads or syntax verification. Verify no stale links or history updates, no leaked leases and continued service for independent consumers.
- [x] 3.3 In the CLI and real Extension Development Host, verify the linked hierarchy, re-export, unregistered base and constructor intersection. Check a new unbuilt property, an alias-only edit retaining a verified field, an invalidated location, a rebuild with byte-identical declarations and artifact removal. Compare canonical targets, exact F12 links, hover, completions, values, Problems and CLI diagnostics and ensure the external source stays outside the consumer.

## 4. Delivery and integration

- [x] 4.1 Verify the installed VSIX offline with mapped, JSDoc and fallback links, required bundle dependencies and notices. Update extension and compatibility documentation with the supported roots, limits, fallback behavior and distinction between navigation and installed metadata. Check examples against actual links.
- [x] 4.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `git diff --check` and `pnpm exec openspec validate --all --strict`. Report packaging and real host results and any skips separately.
- [x] 4.3 The orchestrator repeats 1.3 with the same driver and runs `pnpm perf:compare --base <starting-sha> template large`. Check first and warm request times, reads, bytes, parsing, native operations, project counts and cleanup, then investigate regressions before acceptance.
