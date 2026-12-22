# Tasks

[#81](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/81) owns the [research and decision](../../../docs/research/2026-12-17-declaration-metadata-recovery.md). The following work is for [#6](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/6) and [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62) after approval. Keep declaration-map navigation independently deliverable. Only the orchestrator runs performance measurements, serially without competing builds or tests.

## 1. Controlled baseline and shared evidence

- [x] 1.1 Before runtime changes record the starting SHA, tool versions and local edits. Reproduce the research probes at their recorded revision. Port the built library and declaration-only control into shared fixtures. Verify the four property errors, exact server inputs and the documented attribute in a real host.
- [x] 1.2 Add a repeatable fixture workload with instrumented artifact reads, bytes, parses, project counts, template passes and cold and warm timings. Document the command in the performance guide. Run the same driver against the starting build for one and four consumers, with and without a CEM, and record baseline results outside Git.
- [x] 1.3 Define framework-neutral serializable provenance and independent name, member and configuration evidence. Document the registry contract. Exercise eager and lazy views, JSON serialization, opaque current type references and unaffected declaration-only and JS-only packages.

## 2. Optional CEM adapter under #6

- [x] 2.1 Read supported local manifests from package metadata and explicit configuration within trusted roots. Document supported versions and paths. Test complete, missing, newly created, malformed, unsupported, oversized, remote and escaping inputs without executing package code.
- [x] 2.2 Resolve canonical package instances, exports, symlinks, declarations, inherited references and member owners. Verify direct and re-exported aliases, separate installed versions, unregistered bases and ambiguous constructor intersections with positive and negative fixtures.
- [x] 2.3 Merge explicit mappings and documentation by fact. Test partial manifests, omitted accessors, readonly and private members, stale metadata, disabled fields, confirmed JS absence, unresolved runtime candidates, unknown converters and manifest-only hints. Prove that type text cannot change checker decisions or create members.
- [x] 2.4 Track manifest and resolution changes including misses. Verify replacement, removal and creation with byte-identical declarations against fresh discovery. Document fallback and include a clean packaged consumer without a manifest.
- [x] 2.5 Compare cold time to the first attribute completion and full eager collection with and without a CEM for the same package. Verify hints, provenance, source precedence and artifact counters with installed JS and declarations alone. Keep timings outside Git.

## 3. Targeted installed JS under #62

- [x] 3.1 Resolve matching runtime modules using package identity, active conditions and bounded export and owner paths. Test divergent types and runtime entries, nested versions, cycles, denied reads and shadow packages. Assert unchanged consumer membership and zero additional resident dependency projects.
- [x] 3.2 Recognize supported compiled Lit decorators by import binding, helper, receiver and literal key. Reuse existing option semantics. Test named aliases, state, reflection, converters, shadowing, unrelated decorators and unsupported transforms. For [review P2](review.md), compile separate `readOnly` fixtures with `@property()`, `@property({attribute: true})`, `attribute: 'isReadOnly'` and no reactive evidence. Verify exact binding lookup and completion in eager and lazy modes, preserved spelling and boolean type, and no inferred alias in the negative control. Document supported forms and fallback.
- [x] 3.3 Verify supported static maps, observed attributes, runtime registration and documented events. Demonstrate that dependency render code stays unexamined and no out-of-program dispatch becomes a checker type.
- [x] 3.4 Resolve conflicting CEM and current implementation facts, including alias-only rebuilds, inherited overrides, ambiguous mixins and collisions. Check both lookup orders, preserved independent fields and no guessed lowercase fallback. Verify cold and cached results agree.
- [x] 3.5 Cover [review P1 on field documentation](review.md). Rebuild only JS from `appearance` to `variant-name` while retaining the field's old `@attr` and byte-identical declarations. Verify eager and lazy lookups in both orders, retained descriptions and ranges, disabled and state variants, and a standalone documented attribute control.
- [x] 3.6 Cover [review P1 on CEM validation](review.md). Hold the declaration and manifest constant across absent JS, unsupported standard decorators, opaque or malformed output, denied reads, exhausted budgets and verified contradictions. Assert exact active names, preserved prose, conversion and coverage separately. Verify a known name with an unknown converter and recovery after restored access or replacement.

## 4. Shared consumers and publication under #62

- [x] 4.1 Integrate name, toggle, literal, hover and definition eligibility in core. Test both collection modes against the feature matrix, exact inherited selections, documented-only bindings, conversion uncertainty, collisions and visibility. Document the shared API.
- [x] 4.2 Cover partial evidence, absence and incompatible writes in rule and CLI integration tests. Compare CLI and Problems ranges, suppression and severity. Exercise exit codes 0, 1 and 2, unchanged input selection and multiple consumers. Document the CLI's coverage behavior.
- [x] 4.3 Reconcile artifact observations with active project leases and existing triggers. Test disk-only updates, new and removed files, package redirection, overlay precedence, cancellation, concurrent readers, eviction, restart and independent projects. Compare each successor with fresh discovery.
- [x] 4.4 Extend the development-host and installed VSIX tests to cover linked and installed dependencies, confirmed and withheld features, exact F12 spans and stale requests. Update the baseline research instructions, editor guide and parity evidence. Verify that unbuilt mapped source never grants a binding.
- [x] 4.5 Replay 3.5 and 3.6 in the CLI and real Extension Host. Reverse consumer and query order. Compare normalized Problems and CLI findings under matching settings. Verify enabled and disabled unknown-name rules in core, exact completion, hover and F12 outcomes in the editor, no stale JSDoc fallback and no late coverage update after recovery.

## 5. Integrated verification

- [x] 5.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm exec openspec validate --all --strict` and `git diff --check`. Record the installed extension, real-host, CLI and packaging outcomes and any skips.
- [x] 5.2 Repeat 1.2 with identical drivers. Run `pnpm perf:compare --base <starting-sha> template edit eager lazy large large-edit large-member`. Report paired changes, variability and counters, repeat investigation signals and check zero additional steady-state reads, parses, template passes and projects.

## 6. Implementation review

- [x] 6.1 Reproduce [the implementation review](review.md#implementation-blockers) on the base and candidate. Verify temporary JS Programs, direct import identity, cancellation, overlapping reads and disposal in Native Preview.
- [x] 6.2 Restore checker-backed JS source and compiled decorators. Reuse framework strategies, isolate the consumer and test local import identity, shadowing and the neutral recovery boundary with a custom provider.
- [x] 6.3 Recover separate bootstrap and CEM registrations, including removal and canonical member types in both modes.
- [x] 6.4 Separate CEM claims from coverage, preserve standalone attributes and withhold conflicting documented aliases. Verify the configured unknown-name outcomes and navigation in both orders.
- [x] 6.5 Measure actual Program lifetimes, memory, cold and warm work against both earlier builds. Run the integrated checks, including Native Preview and the installed VSIX.
- [x] 6.6 Resolve supplementary converter references at each lexical use in the Lit strategy. Cover all five shadowed constructors, same-name controls, conversion coverage, confirmed aliases and value completions in both modes.
