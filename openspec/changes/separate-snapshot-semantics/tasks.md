# Tasks

## 1. Characterize the sequential implementation

- [x] 1.1 Run the project's local `pnpm perf` suite serially before editing runtime code. Use the same harness throughout and capture the revision, commands, medians, variability and RPC counters in the task conversation. Do not write a baseline file.
- [x] 1.2 Cover eager and lazy reads, setter write targets, signatures, expression ranges and ordered member and parameter issues in the engine tests. Confirm that existing results and deferred materialization are reproducible before changing the collector.
- [x] 1.3 Exercise same-type references in both lookup orders across an overlay, including a reused member, an invalidated member and an expression. Check explicit successor eligibility and distinguish any pre-existing failure from a refactor regression before changing reference identity.

## 2. Establish snapshot ownership

- [x] 2.1 Isolate neutral project identity, range and reference types from the mixed CEM contracts. Preserve re-exports and verify existing public consumers compile unchanged.
- [x] 2.2 Introduce an internal semantic service at final snapshot construction. Inject it into collection and member resolution. Verify that every consumer of that snapshot uses the same program, checker and handle store and that no public package export exposes native handles.
- [x] 2.3 Move expression node indexing, position and range queries, type text, assignability and handle resolution into the service. Run semantic and template-session tests for an expression before any enrichment, repeated range lookups, foreign projects, stale expressions and valid checker comparisons.
- [x] 2.4 Keep reuse decisions and member origin keys in discovery. Pass opaque origin tokens and typed callbacks into generic handle storage without exposing component records. Test the same-type matrix from 1.3, concurrent deferred recollection once per reused component, independent read and write lookup, signature resolution, invalidation and rejection of the wrong handle kind.
- [x] 2.5 Use a plain TypeScript file as an internal isolation test only. Construct the snapshot service without a collector or framework strategy and verify range reuse and rejection of expired references. Keep the public lazy query scenario on a Lit binding before component enrichment.
- [x] 2.6 Add a repeatable dependency check for the service, store, helpers and neutral contracts. Verify the transitive import graph including type-only imports excludes CEM, the mixed contracts module, discovery, framework and template code, and the analyzer core.
- [x] 2.7 Verify stable origins in eager and lazy lookups, including inherited members. Reject conflicting native handles and kinds without altering the first mapping. Count class collections and instance resolutions across concurrent read, write and signature callbacks for both successor paths.

## 3. Narrow collection and migrate callers

- [x] 3.1 Limit the collector to component collection. Update eager discovery, lazy enrichment, member queries and type materialization to use their respective collaborators. Verify ordering, issue content, inherited members and unchanged-record reuse with the discovery suites. Keep scheduling sequential.
- [x] 3.2 Route session and template operations through the semantic service captured for the operation. Verify registry and template integration tests for boolean, event and property bindings, feature results, explicit package roots, dependency template rejection, cancellation and supersession.
- [x] 3.3 Test snapshot replacement and disposal with bounded retention, including overlapping initial requests. Update the architecture guide and agent guidance to identify the new owner, distinguish public API extraction from usage checks, and describe the remaining binding adapter accurately.
- [x] 3.4 Exercise the existing standalone entry point with vanilla and Lit components. Check public metadata, member queries, comparison of an expression with a member write reference and disposal without loading the core or supplying a session.

## 4. Verify the collector split

- [x] 4.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm exec openspec validate --all --strict`. Check the packaged API and the discovery, registry and template scenarios against the pre-refactor behavior.
- [x] 4.2 Repeat the same local performance suite serially. Compare eager collection, lazy scope, enrichment, large-project edits and template operations including request counts and bytes. Explain sustained regressions and confirm cached operations retain their existing RPC guarantees.
- [x] 4.3 Map the [discovery delta](./specs/ts7-component-discovery/spec.md) to passing tests. Confirm no new package, workspace dependency, public query API, binding migration or batching change entered #39.

## 5. Address the [review](./review.md)

- [x] 5.1 Reproduce eviction during a pending comparison at retention bounds zero and one. Cover concurrent reads and shutdown.
- [x] 5.2 Keep captured snapshots alive until the last reader releases them. Preserve immediate successor publication, stale-reference rejection and cancellation.
- [x] 5.3 Run the regression tests, workspace checks and strict validation. Compare the seven local performance scenarios before and after the fix.

## Scenario coverage

The [discovery delta](./specs/ts7-component-discovery/spec.md) is covered by the following engine suites. Paths are relative to [the engine tests](../../../packages/cem-analyzer-ts7/test/).

| Scenarios                                                        | Evidence                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Expression before enrichment, lookup order, asymmetric accessors | `snapshot-references.test.ts` queries a Lit expression before or after lazy lookup and compares it with both accessor roles.                                                                                                                                             |
| Standalone discovery and assignment through opaque references    | `prefilter.test.ts` checks vanilla and Lit components with opposite assignment results and disposal.                                                                                                                                                                     |
| Stable origins and conflicting registrations                     | `snapshot-semantics.test.ts` checks inherited origins and both conflict cases. `snapshot-references.test.ts` repeats inherited lazy lookups.                                                                                                                             |
| Invalidated members, stale expressions and released predecessors | `snapshot-references.test.ts` changes one of two same-type members in both orders and modes with zero retained predecessors. `lazy-discovery.test.ts` covers retention and disposal.                                                                                     |
| Concurrent successor queries                                     | `snapshot-references.test.ts` counts eager class collection and lazy instance lookup across concurrent reads, writes and signatures, including scope expansion.                                                                                                          |
| Incorrect kind and foreign project                               | `snapshot-semantics.test.ts` checks both wrong-kind directions and foreign references. `snapshot-references.test.ts` checks rejection before deferred collection.                                                                                                        |
| Overlay overtakes a query                                        | `snapshot-references.test.ts` interrupts a lazy lookup and forces eviction during a comparison at bounds zero and one. It verifies stale references before and after release.                                                                                            |
| Shutdown during native work                                      | `snapshot-references.test.ts` closes the session during an eager update and with two readers after lazy scope expansion, including cancellation. It also checks a failed binding with another lookup pending. `cold-lazy-concurrency.test.ts` covers initial operations. |

## Workflow follow-up

- Review and archive #39 after verification. Prepare a separate OpenSpec change for standalone and embedded discovery. Cover the direct TS7 dependency of `analyzer-core`, ownership and disposal, graph expansion, overlays and safe member type resolution. Reconcile discovery and registry contracts and package guidance before implementation.
- After embedded discovery is verified, revise `move-lit-binding-policy-to-core` for direct TS7 expression and binding checks on the shared snapshot. Keep native objects out of host-facing contracts. Verify the migration in its own PR.
- Resume #34 only after all three PRs pass their checks. Measure the resulting sequential implementation before applying batching.
