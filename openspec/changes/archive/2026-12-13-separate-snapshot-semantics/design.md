# Design

## Context

The [proposal](./proposal.md) covers #39. Today `SnapshotFactory` passes the final program to `createSemanticCollector`. The collector creates a handle store and a member resolver, indexes expressions, handles record reuse and answers checker queries. Even a plain expression lookup depends on a collector that understands CEM.

The [discovery delta](./specs/ts7-component-discovery/spec.md) adds constraints to the accepted [discovery](../../specs/ts7-component-discovery/spec.md), [registry](../../specs/component-registry/spec.md) and [template analysis](../../specs/lit-template-analysis/spec.md) contracts. Preserve the cancellation boundary for committed mutations. A registered successor resolves an eligible logical reference to a fresh handle before any checker call. Direct use of foreign handles remains forbidden.

## Goals / Non-Goals

- Give all semantic queries within one final snapshot the same identity and lifetime, independent of collection order.
- Separate reference lifetime, expression indexing and successor validation from the traversal of component classes. Keep these responsibilities internal to the engine.
- Retain the current public surface and observable results. Keep package creation, shared session injection across packages, binding API migration, metadata additions and batching outside #39.

## Decisions

### Protect pending operations during snapshot replacement

The session captures the active state and starts a reader in `SnapshotRetention` before the first asynchronous step that uses that state. Pure queries finish against the captured checker. Lazy operations that can publish results also check that the captured state is still current before modifying the registry.

The retention bound limits the history of previous snapshots. Eviction removes a snapshot from history immediately, even at bound zero. If any operations are still using it, the last reader disposes it on completion, failure or cancellation. The successor is available to new queries throughout this cleanup. Concurrent readers never extend the validity of old references.

Eager and lazy overlay changes share the mutation queue so each replacement retires its predecessor once. Shutdown stops admission, waits for pending mutations, cold programs and readers (including those using evicted snapshots), and closes the client after native disposal.

### Construct collaborators once per final snapshot

After graph expansion and any index graph rebuild, `SnapshotFactory` constructs one private `SnapshotSemantics` with `final.project.program`, its checker, project identity and the final snapshot ID. It creates the component collector and member resolver with narrow views of that same service. Keep the three collaborators separate on the discovery side so a query can bypass collection. Temporary programs used during graph expansion receive no service.

`SnapshotSemantics` owns the handle store, range index, type lookup, type text, assignability and registration of successor resolvers. The existing session remains responsible for native snapshot retention and disposal. A second checker, a global cache and a separate TS7 process would each introduce a competing lifetime.

| Consumer                            | Responsibility                                                                         | Dependency                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Component collector                 | Collect source files, classes, members, parameter metadata and ordered issues          | Snapshot checker access and registration of member types and signatures |
| Member type resolver                | Resolve read and write targets and materialize deferred types                          | The same snapshot semantic operations                                   |
| Eager reuse and lazy query tracking | Determine eligible records and bind their previous references to current member lookup | Registration of typed successor callbacks                               |
| Session and extraction              | Route queries, check cancellation and register expression nodes                        | Position, range and reference operations on the captured snapshot       |
| Binding adapter during migration    | Interpret Lit values using the current checker                                         | Generic resolution on the same captured snapshot                        |

Use narrow internal dependencies. Passing the former collector interface through a new facade would leave collection and queries coupled. In #39 the native program, checker, nodes and resolved types stay inside the engine.

### Limit the abstraction to snapshot-specific behavior

Keep `SnapshotSemantics` private. It ties opaque references and expression ranges to a particular snapshot, rejects invalid handles and resolves eligible successors. Retain the checker operations required by existing callers. Use TS7 directly for native type operations within the engine. A separate package or a parallel API for every checker method would add a second interface without a separate responsibility.

Keep the service, handle store, source position and range helpers and their neutral contracts together. Check both runtime and type-only imports transitively. This group may use TypeScript APIs and generic utilities. It must have no dependency on `custom-elements-manifest`, CEM contracts, discovery or session orchestration, framework strategies, template analysis or the core.

Today `handles.ts` imports `ProjectIdentity` and `SemanticReference` from the mixed `contracts.ts` module. Define these neutral types and `SourceRange` once in a dependency-free module and re-export them through the existing contracts where required. Keep their public shapes stable. Importing the mixed barrel from the generic code would preserve a reverse dependency even with type-only imports.

`MemberTypeResolver` stays with discovery because it understands declaration evidence, member names and serialization. Discovery also owns class traversal, module inclusion, framework evidence, registration, invalidation and record reuse. Keep the current binding adapter outside the generic group. No public fact-query endpoint is needed for #39.

### Separate ownership from reuse decisions

Discovery knows which records survived invalidation. It supplies lazy callbacks for eligible member reads, writes and signatures. Keep the existing single deferred recollection per reused component. The generic service validates project, snapshot and handle kind, stores the callbacks and resolves them on demand. It never searches component records or invokes collection independently.

Keep expression references distinct from transferable member references even when the checker interns the same type. A stale expression must fail after an overlay. A reused member can resolve through an explicitly registered successor. An invalidated member must never acquire a successor solely because its type equals a reused member's type. Test both lookup orders. Compare opaque references by their valid relationships and resolution results, never by allocation sequence.

Within one snapshot, the primary key for a logical member reference is its origin. Discovery builds an opaque token from the owning component's canonical declaration ID, the member name and the role (read, write or signature). Inherited declarations use the derived component as owner. The store never interprets this token. The same origin, handle kind and native object return the original reference. Registering another kind or native object for an occupied origin is an invariant violation. Reject it and preserve the original mapping. A new snapshot has its own store and may legitimately resolve a different native object.

Single-flight applies per reused component in the successor snapshot, across all roles and callbacks. In eager discovery the first reference starts one deferred class collection shared by every registered member. In lazy discovery the tracker registers previously issued queries, including materialized signatures. Their callbacks share one instance-type resolution keyed by component ID in the current member resolver. They query individual members without a full class collection. Registering either path does no checker work. Test concurrent reads, writes and signatures and count class-level work for both paths.

### Keep discovery scheduling local

Collection determines which member and parameter requests are independent. Retain the sequential loops during #39. Keep the checker service free of a general queue, implicit flushes or new awaits before dispatch. Those changes could fragment synchronous request groups or serialize unrelated queries. The session's mutation queues continue to protect publication.

### Shared TS7 context in the next PR

The target dependency graph keeps the four workspace packages. Arrows denote direct dependencies. #39 leaves the current dependency rules in force.

```text
CLI and VS Code → analyzer-core → cem-analyzer-ts7
                        │                 │
                        └──→ TypeScript 7 ←┘
```

The core will use TS7 directly for expression and binding analysis. Discovery will keep framework recognition, public API extraction, member lookup, module inclusion and record reuse. Both packages must use a compatible TS7 runtime and the same final program, checker and snapshot for a comparison. Sharing a TypeScript version alone does not establish that identity.

| Mode       | Context owner      | Discovery lifetime                                                                                                              |
| ---------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Standalone | `cem-analyzer-ts7` | Create and dispose the native context through the existing entry point. No dependency on the core.                              |
| Embedded   | `analyzer-core`    | Borrow the owner’s context and release only discovery-owned resources. The core controls updates, retention and final disposal. |

In embedded mode discovery can identify additional roots during graph expansion. Coordinate any rebuild with the owner and publish the final context and discovery view together. An operation captures one generation. An intervening overlay must never pair an expression from an earlier checker with a member from its successor. Preserve cancellation before publication, bounded retention and disposal after pending work releases its snapshot.

### Resolve member targets inside the shared context

The next PR must settle how the core can compare an expression with a member type while preserving opaque references. A candidate is a snapshot-bound resolver supplied by the context owner to discovery. Discovery registers the actual read and write types during collection or lazy lookup. The core resolves the write reference inside the captured context and calls that checker's `isTypeAssignableTo`. Hover uses the read type. The resolver validates project, snapshot and handle kind and accepts only explicitly eligible successors. Prove this with an asymmetric setter, a stale expression and a reused member before choosing the API.

Keep native objects out of CEM records, registry DTOs, diagnostics and CLI or editor results. The accepted [registry contract](../../specs/component-registry/spec.md) delegates checker operations to discovery and the [discovery contract](../../specs/ts7-component-discovery/spec.md) keeps references opaque outside the engine. Review these guarantees and prepare explicit deltas for changed ownership or access before implementing the embedded path. Update the [dependency rules](../../../.agents/docs/architecture.md) and [architecture guide](../../../docs/architecture.md) in that PR. No new general-purpose fact-query API on discovery is planned.

## Risks / Trade-offs

- **Hidden CEM dependency** → verify the generic import graph including type-only dependencies and run queries against a plain TS7 program without constructing a collector.
- **Stale references or a second store** → exercise eager reuse, lazy enrichment, assignability and template expressions against the same snapshot and after replacement. Reject foreign projects and wrong handle kinds.
- **Cycles and retained snapshots** → pass callbacks for eligible successors, capture only current dependencies, and test disposal under the configured retention bound. Keep ownership out of temporary programs.
- **Silent performance changes** → compare before and after #39 with identical local workloads, including RPC counts, transferred bytes and cached queries. Investigate sustained changes before establishing the separate #34 comparison.
- **False equivalence from unchanged diagnostics** → compare ordered records, issues, parameter flags, getter and setter types, completeness, registration evidence and feature ranges.

## Migration Plan

1. **Collector split (#39, this PR).** Characterize sequential behavior, isolate generic contracts, wire the service and migrate callers. Preserve package exports, session ownership and the existing binding adapter. Verify this change independently. It can be reverted without migrating stored data.
2. **Support embedded discovery.** Specify the direct TS7 dependency of `analyzer-core`, standalone and embedded ownership, synchronized updates and checked access to member types in a separate change. Verify both modes with the existing binding adapter still in place.
3. **Move Lit binding and expression analysis to the core.** Revise `move-lit-binding-policy-to-core` for direct TS7 access before applying it. Replace the proposed generic fact forwarding through discovery and the registry. Preserve diagnostics, issues, ranges and property features while migrating the adapter.
4. **Resume #34.** Keep the batching worktree separate until all three PRs are verified. Take a fresh baseline on the resulting sequential implementation.
