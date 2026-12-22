# Tasks

Plan two independently verifiable commits in one PR for [#44](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/44). Groups 1–2 establish shared ownership with the current adapter. Groups 3–6 migrate checks to the core, remove the adapter and verify the combined result.

## 1. Verify the starting point

- [x] 1.1 Start from the merged collector split [#39](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/39). Review the three proposed deltas alongside accepted discovery, registry and template contracts. Identify the current client, snapshot and adapter owners and verify no batching changes are present.
- [x] 1.2 Check the current self-managed discovery and registry entry points with explicit roots and consumer projects. Record how the tests cover eager and lazy initialization, configured references, graph expansion, cancellation, retention and disposal.
- [x] 1.3 Run `pnpm perf` serially for all seven workloads following the [performance guide](../../../.agents/docs/performance.md). Record the revision, environment, timings and counters in the task conversation only.
- [x] 1.4 Characterize public results with `tests/template-analysis-integration.test.ts` and the engine's `binding-types.test.ts` and `template-session.test.ts`. Pin diagnostic and issue codes, ordering, severity, type text, UTF-16 ranges, feature DTOs and incomplete cases for comparison after migration.

## 2. Establish shared snapshot ownership

- [x] 2.1 Define the [embedded integration boundary](./design.md#share-the-native-context-while-keeping-the-engine-independent) and preserve the self-managed root entry point. Align the core's direct TypeScript dependency, lockfile, packed fixtures and package guidance. Build and verify both exports in an isolated consumer, with no reverse dependency or leaked native types in host contracts.
- [x] 2.2 Allow discovery to borrow a context without owning its client. Exercise self-managed and embedded execution with explicit roots and consumer configs in eager and lazy modes. Compare ordered records, issues, evidence, completeness and member roles. Test detach, double disposal and failure during initialization.
- [x] 2.3 Coordinate scoped and project-wide graph expansion with the owner. Force additional roots, configured source redirection, overlay removal and a failed rebuild. Verify only the final program supplies services, temporary snapshots are released once, unreachable imports are pruned and cold lazy creation stays deferred.
- [x] 2.4 Make the core project session own the shared client, queue, overlays, snapshot retention and publication. Test that scope, view and context commit together, failure or cancellation before commit preserves the previous state and abort after commit preserves the successor. Verify concurrent first requests and queued edits.
- [x] 2.5 Bind checked member resolution to the captured context and the existing handle store. Test wrong kinds, foreign sessions with identical files, stale expressions, same-type member invalidation and concurrent read, write and signature successor requests. Verify one deferred resolution per reused component.
- [x] 2.6 Verify shutdown and timing through the registry. Cover readers of evicted snapshots at bounds zero and one, updates during shutdown, idempotent disposal, disabled instrumentation, shared reset and graph fallback counts. Confirm a direct checker request is counted once.
- [x] 2.7 Document both ownership paths in `docs/architecture.md` and `.agents/docs/architecture.md`. With the adapter still in place, run `pnpm test:discovery` and `pnpm test:registry` and prove an internal comparison uses the final checker for both an expression and an asymmetric setter. Continue with the binding migration in this same PR.

## 3. Resolve expressions and targets in the core

- [x] 3.1 Connect template analysis to the core-owned context associated with the registry. Document the lifetime in the core session API guidance. Verify that `createTemplateAnalysisSession` keeps its public call shape and neither the registry view nor host DTOs expose native objects.
- [x] 3.2 Resolve the original complete expression through TS7 in the captured program. Test exact ranges for calls and conditionals, repeated lookups, project references, same-file offsets after edits and expression lookup before lazy enrichment. Count program creation and verify no duplicate parsing or unrelated enrichment.
- [x] 3.3 Resolve public member references through the checked access added in 2.5. Test the [registry scenarios](./specs/component-registry/spec.md) with asymmetric accessors, unavailable writes, alias resolution, same-type member reuse, invalidated members, stale expressions, wrong kinds and foreign projects.
- [x] 3.4 Use the shared checker for property assignment and type text. Compare diagnostic text and spans against the characterized results. Test setter-only write semantics, getter hover, readonly and unsupported generic targets, and conflicting documentation text.
- [x] 3.5 Hold the captured snapshot until all work settles. Extend core concurrency tests for replacement during lookup, scope expansion, eviction at bounds zero and one, shutdown with concurrent readers, a failed operand with a pending sibling, cancellation and retry. Verify no stale publication, no rollback after an overlay commit and exactly one native disposal per retired snapshot.
- [x] 3.6 Test [view generation transitions](./design.md#distinguish-snapshot-identity-from-view-generation) in registry and template integration tests. Force lazy enrichment to advance G to H without replacing the checker. Assert that analysis reports H, completion uses H and cached G remains immutable. Interleave a competing refresh before adoption and before publication. Verify both reject stale work, including empty feature results, without weakening the snapshot checks.

## 4. Migrate the Lit rules and their tests

- [x] 4.1 Move classification into an internal core collaborator using the captured checker. Migrate real TS7 tests for canonical directives and sentinels, aliases, local lookalikes, recursive and shared constraints, explicit `any`, error types and unsupported evidence in either branch order.
- [x] 4.2 Move static-value detection. Test direct, inherited, constrained and uncertain substitutions, suppression within the affected document, independent nested templates and ordinary HTML. Verify unchanged document reuse never reuses prior semantic answers.
- [x] 4.3 Move boolean compatibility and listener checks. Test alias mapping, source and target distinctions, literals, unions, intersections, nullable and generic values, callable objects, erroneous `handleEvent` and incomplete evidence. Document the existing stricter boolean policy.
- [x] 4.4 Switch the core template session to the new checks. Run the [template scenarios](./specs/lit-template-analysis/spec.md) in eager and lazy modes, including overlay removal, open-file admission, dependency exclusion, referenced sources, cancellation, completion, hover and definition. Compare with the results from 1.4.

## 5. Remove the adapter and verify package boundaries

- [x] 5.1 Remove both `getTemplateBindingSemantics` lookups, the strategy hook, engine implementation and binding-specific engine exports. Update registry and host doubles, including `coordinator-races.test.ts`. Verify built declarations and consumers preserve both core compatibility aliases and expose no new type inspection API.
- [x] 5.2 Keep the [standalone discovery scenarios](./specs/ts7-component-discovery/spec.md) covered by engine tests. Verify vanilla and Lit metadata, independent extraction and assignability, explicit dependency roots, no extra binding work during collection and no metadata inferred from templates or consumer selectors.
- [x] 5.3 Preserve the reader lifetime tests in `snapshot-references.test.ts`. Move the boolean sibling failure case to the core alongside the new binding implementation. Confirm both suites exercise the corresponding ownership boundaries and the engine runs without loading the core.
- [x] 5.4 Update `docs/architecture.md`, `.agents/docs/architecture.md` and API migration guidance. Check examples against the packed entry points. Confirm no engine dependency on the core, imports of private engine modules, duplicated type model or binding policy in the CLI and editor.

## 6. Verify the migration before batching

- [x] 6.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm exec openspec validate --all --strict`. Check packed consumers, CLI and the real Extension Development Host. Map each delta scenario to passing evidence and verify the accepted contracts still hold.
- [x] 6.2 Repeat `pnpm perf` serially on the same fixtures and settings. Compare cold and warm medians, variability, p95 where available, RPC, transferred bytes and source files. Repeat flagged runs per the guide, explain sustained regressions and confirm cached operations and output checks still pass.

## Scenario coverage

Scenario numbers follow the order of the headings in each delta. Paths are relative to the repository root. Run `pnpm test` for the combined suite, including packed consumers, CLI and the Extension Development Host.

### [Component registry](./specs/component-registry/spec.md)

- 1–4. `packages/analyzer-core/test/semantics.test.ts`, `session.test.ts` and `tests/registry-integration.test.ts` cover assignment, conflicting display text, identity and live types.
- 5–9. The registry integration suite and core session tests exercise consumer projects, updates, publication at commit, disposal, eviction and concurrent shutdown. `tests/template-analysis-integration.test.ts` checks the final setter after JS dependency expansion.
- 10–14. The core session cancellation matrix covers read-only queries and both sides of cold and active mutations. The engine’s `test/overlay-removal.test.ts` covers restoration.
- 15–17. The core session timing tests measure reset, disabled instrumentation and one direct checker request. The engine’s `test/project-references.test.ts` verifies fallback counts.
- 18–21. `packages/analyzer-core/test/registry.test.ts`, template integration and `tests/packaging.test.ts` cover aliases, different accessor roles, inaccessible writes and the adapter-free surface.
- 22–25. The template tests interleave enrichment, competing refreshes and replacement. `packages/cem-analyzer-ts7/test/snapshot-references.test.ts` checks shared primitive types, distinct member origins and concurrent successor lookups.

### [Lit template analysis](./specs/lit-template-analysis/spec.md)

Use `tests/template-analysis-integration.test.ts` together with the focused suites below.

- 1–4. JS dependency setters, compound expressions and a static HTML lookup spanning enrichment exercise the final checker. `packages/cem-analyzer-ts7/test/embedded.test.ts` rejects foreign, expired and wrong-kind references.
- 5–8. Canonical and local values, generic cycles, shared constraints, both branch orders and nested static markup exercise classification. `packages/analyzer-core/test/binding-types.test.ts` covers inherited and conditional static types.
- 9–12. Accessor hover, write availability and Lit attribute aliases exercise target selection. The boolean matrix in `binding-types.test.ts` distinguishes source and target decisions.
- 13–15. The listener matrix, erroneous members, unknown expressions and listener unions exercise callable, incompatible and incomplete results.
- 16–17. The referenced project, overlay restoration, legacy diagnostic and property features cover immutable results, spans and DTOs across both modes.
- 18–20. Lazy analysis and completion tests force generation changes before adoption and publication, including empty results and cache invalidation.
- 21–23. Pending comparisons at retention bounds zero and one, a failed boolean operand during shutdown and cancellation with retry cover lease lifetime.

### [TS7 discovery](./specs/ts7-component-discovery/spec.md)

Engine suite paths below are relative to `packages/cem-analyzer-ts7/test/`.

- 1–4. `semantics.test.ts`, `snapshot-references.test.ts` and `embedded.test.ts` cover real comparisons, stale references, native types and identical foreign projects.
- 5–7. `embedded.test.ts` compares both owners across input and collection modes. The shutdown tests in `snapshot-references.test.ts` exercise self-managed retirement. The two `owner shutdown drains` tests in `embedded.test.ts` hold eager program creation and lazy configuration reading open during disposal and verify cleanup order, rejection and absence of late publication.
- 8–10. `module-graph-incremental.test.ts`, `project-references.test.ts`, `embedded.test.ts`, `cold-lazy-concurrency.test.ts` and `overlay-removal.test.ts` cover graph replacement, rollback, cold admission and pruning.
- 11–15. `embedded.test.ts` checks documented CSS parts against implementation markup. `tests/discovery-integration.test.ts` and `tests/template-analysis-integration.test.ts` cover framework evidence, explicit dependency roots and the separate consumer boundary.
- 16–17. `template-session.test.ts` and `snapshot-references.test.ts` exercise extraction and generic comparisons. `tests/packaging.test.ts` exercises the packed root and embedded exports and checks dependency direction.

## Workflow follow-up

- Review shared ownership and binding migration together in one PR. Archive the change separately after acceptance.
- Resume [batching #34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34) on the verified sequential implementation. Adapt the prototype and measure again before and after that work.
