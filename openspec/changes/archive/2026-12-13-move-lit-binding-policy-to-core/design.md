# Design

## Context

The [collector split](../archive/2026-12-13-separate-snapshot-semantics/design.md#migration-plan) landed in [#42](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/42) and was archived in [#43](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/43). Discovery now separates component collection, member resolution and snapshot semantics. The template session still asks the registry for `getTemplateBindingSemantics('lit')`. The registry delegates to discovery, where a framework strategy inspects native types.

The [proposal](./proposal.md) combines embedded discovery and migration of consumer checks in one PR. The current [package guidance](../../../.agents/docs/architecture.md) and [registry session contract](../../specs/component-registry/spec.md#requirement-discovery-backed-registry-session) still require delegation to the engine. Update these boundaries in this change, alongside the direct TypeScript dependency and the [registry delta](./specs/component-registry/spec.md).

## Goals / Non-Goals

- Give the core direct access to expression and target types within one operation. Keep native objects private to the shared context and its internal consumers.
- Preserve standalone discovery, public template results and the cost of collection when no templates are checked.
- Leave public API inference from component markup, CSS selector validation, new binding kinds, ordinary attribute conversion, event payload checks, editor delivery and batching outside this change.

## Decisions

### Share the native context while keeping the engine independent

Context ownership and discovery inputs are independent. In particular, `mode: 'standalone'` selects explicit roots. It does not determine who owns the client. Keep `createDiscoverySession(options)` self-managed for both input modes. Add an exported `./embedded` integration entry point to `cem-analyzer-ts7` for callers that already own a TS7 context. Using a dedicated export keeps the native integration contract out of the ordinary package entry point.

| Caller                         | Native owner         | Discovery responsibilities                                                                                                                                     |
| ------------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct engine consumer         | Engine session       | Create and close the client, build and retain snapshots, run discovery and answer generic queries.                                                             |
| Registry and template consumer | Core project session | Borrow the context, compute module closure, collect components, resolve members and manage discovery caches. Release only discovery-owned resources on detach. |

Declare `typescript` as a direct runtime dependency of both packages at the same exact workspace version. Update the lockfile, packed-consumer fixtures and dependency guidance. Keep the four existing packages. The engine defines the integration contract and never imports the core. The core imports the declared engine entry points and `typescript/async`. Matching versions alone do not ensure matching checker instances.

The core project session creates one client per registry session and supplies the embedded owner operations for program construction, replacement, read leases and retirement. Factor the existing session machinery into reusable operations so the self-managed entry point and the core use the same lifecycle rules. Only the data in a registry view crosses the host boundary. Keep native objects out of both the view and serialized results. Keep the owner private to the core session, accessible to template analysis through an internal association with the registry. Preserve the public registry and template factory call shapes.

### Publish a matching context and view

1. Serialize scope changes, overlay updates and removals through one mutation queue. Prepare the prospective overlay map and graph from the committed state. Preserve cold lazy admission, project references, virtual inputs, symlinks and the existing file membership checks. A lazy session must not build the program at construction.
2. Discovery determines the required module closure. During expansion of the collection or registration graph it requests additional roots from the owner. The owner builds any replacement against the same candidate inputs. Keep temporary programs private and release each exactly once when unused. Reconcile reachability after edits before promoting previous imports to roots.
3. Construct the snapshot services once for the final program. Prepare the discovery result and registry view against that context. Stage changes to scope, successor registrations and invalidation until the candidate is valid. An error or abort before commit discards the candidate and preserves the previous state.
4. Commit the context, discovery result and view together without an asynchronous gap. Cancellation after this point cannot reverse the mutation. Readers keep their original leases. Release evicted snapshots after their last reader finishes, including at a retention bound of zero.
5. On shutdown reject new work, drain cold builders, mutations and readers, detach discovery, release owned snapshots and close the client last. Repeated disposal shares the same cleanup. On failed initialization release only resources acquired by the failing owner.

Use the shared client's opt-in timing and reset operations for the registry. Keep graph fallback counts on discovery results. Adding separate measurements for core and discovery would double-count operations on the same connection.

### Resolve opaque references within a lease

Keep one handle store on the final snapshot's `SnapshotSemantics`. Discovery registers the actual type or signature during collection or lazy resolution and retains authority over member origins and successor eligibility. The embedded entry point supplies a scoped resolver tied to the owner's captured native snapshot. It validates the active lease, project, snapshot and expected handle kind before resolving through that store. Reject a mismatched native context even if the source tree and identifiers appear identical.

Within that operation the core can obtain the native member type for its checker. Public callers continue to receive opaque references. Do not copy the handle store into the core, expose a checker on a registry view or reconstruct a target from display text. A transferred member resolves to a fresh handle from the captured checker. Expressions have no transfer rights. Preserve the single deferred lookup per reused component across concurrent read, write and signature requests.

Before switching bindings, prove both ownership paths using the current adapter and a direct internal comparison with an asymmetric setter. Exercise expansion, stale expressions and eligible member reuse. This is a checkpoint inside the PR. Only the final implementation ships.

### Separate component evidence from consumer analysis

| Owner                       | Responsibility                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery strategies        | Recognize frameworks and registrations. Extract declared public metadata from source, declarations, decorators and JSDoc.                                                    |
| Discovery member resolution | Find read and write types, report incomplete evidence and determine which reused member references are eligible for a successor.                                             |
| Core registry               | Index public records, resolve components and attribute aliases, and provide role-specific opaque references from a consistent view.                                          |
| Core template session       | Admit project sources, obtain neutral extraction records, identify Lit tags, manage documents and select binding targets. Publish issues, diagnostics and property features. |
| Internal core Lit checks    | Resolve exact expressions in the captured program. Use its checker for type inspection, property assignment and Lit value, boolean and listener decisions.                   |

An author can document `label` with `@csspart`. A bare `part="icon"` in the component's own template adds no CEM entry. A consumer's `::part(icon)` adds none either. Discovery does not scan render bodies for public metadata. Neutral template extraction serves requested consumer analysis only. Explicit dependency roots remain discoverable as components and excluded as template inputs.

Keep the neutral tagged-template records and generic standalone queries. A general type inspection API on discovery would require forwarding every new type relationship through both sessions. Direct TS7 access in the core avoids that contract and keeps the [discovery](./specs/ts7-component-discovery/spec.md) and [registry](./specs/component-registry/spec.md) surfaces independent of Lit usage rules.

### Capture one context for the operation

1. Preserve eager project-source validation and lazy `projectSourcesOnly` admission. Let graph expansion finish before capturing the final view and its matching context. Acquire the owner's read lease before using native state. Reject a mismatched view before dispatch.
2. Obtain extraction records for that snapshot. Resolve each expression in the same program by canonical file and exact UTF-16 range, using the original expression node even for calls or conditionals. Reuse the existing node index where available. Do not parse a second TS tree or use a token at the start of the expression.
3. Enrich only the components required by the documents. Adopt the returned view under the [generation rules](#distinguish-snapshot-identity-from-view-generation) before combining operands.
4. Ask for the role-specific member reference. Resolve it through the owner's checked access within the lease. Validate project, handle kind and snapshot. Only discovery-approved member successors can supply a fresh handle. Never rebind an old expression or infer eligibility from matching native types. Keep repeat lookups bounded and read and write origins distinct.
5. Check cancellation and currency again before publishing, including cached and empty feature results. Drain every outstanding native request before releasing the lease on success, error or cancellation. A first rejection in parallel work must not release a sibling's checker. Updates can publish while older readers finish. Shutdown rejects new work and waits for cleanup, including evicted snapshots.

Keep checker-derived data within the captured context. Cache exact expression lookups per analysis, including file and range. Discard failed or cancelled work. Immutable parsed documents can be reused under the [existing compatibility rules](../../specs/lit-template-analysis/spec.md#requirement-snapshot-scoped-template-operations). Document history and native snapshot retention have separate bounds. A cancelled template analysis cannot undo a committed overlay change.

### Distinguish snapshot identity from view generation

The captured project, native context and snapshot determine which checker can resolve the operands. Keep them fixed throughout the operation. The registry generation identifies the revision of the evidence used for publication. Lazy enrichment can advance that generation while retaining the same checker.

| Transition                                  | Required action                                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extraction starts on view G                 | Capture its context and use G as the expected generation.                                                                                                                       |
| This operation's `enrich` returns view H    | Check cancellation, captured context identity and that H is still current. Adopt H for subsequent member queries and final checks. Keep the captured expression and read lease. |
| Another refresh overtakes H                 | Reject the superseded operation. Never read the latest generation merely to stamp a pending answer.                                                                             |
| A mutation replaces the context or snapshot | Reject the obsolete operation regardless of generation. Drain pending work before releasing its lease.                                                                          |

Keep `assertCurrentView` strict. Compare against the last deliberately adopted view at publication, including when enrichment did not run. Set `TemplateAnalysisResult.generation` from that same view. Completion can adopt its own enrichment result without mutating an earlier analysis. Cached feature requests must match the current project, context, snapshot and generation or obtain fresh analysis. A later change during a request invalidates even an empty answer.

### Keep Lit policy internal to the core

Use a focused internal collaborator that receives the captured checker and resolved types. Keep native traversal out of registry indexing, template orchestration and host code. Import TS7 through its declared package entry point. Avoid deep imports into discovery or a second model of the type graph.

- **Value classification.** Use canonical declarations for directives and sentinels. An error type can carry the flags of `any`. Detect it first. Walk constituents and constraints with a path-local recursion guard. A shared sibling constraint is valid. Proven unsupported evidence takes precedence over uncertainty.
- **Static HTML.** Check potential static values only for static templates. Follow constituents, bases and constraints conservatively. Suppress dependent verdicts while preserving independent nested documents.
- **Property writes.** Resolve `memberWriteType` and call the captured checker's `isTypeAssignableTo(expressionType, writeType)`. Hover uses the read type. Neither a getter nor CEM text can substitute for an unavailable setter. Format diagnostic text from the checked types.
- **Boolean attributes.** Preserve alias resolution and the existing member read lookup. Check the source first, then the target. Preserve the local policy for nullable values, explicit `any`, literals, unions, intersections and constraints. It is stricter than Lit runtime truthiness.
- **Events.** Inspect call signatures before looking up `handleEvent` at its declaration. Distinguish an absent member, an explicit `any` member and unavailable checker evidence. Preserve union and nullish handling.

The [template delta](./specs/lit-template-analysis/spec.md) extends the accepted diagnostics and feature scenarios. Keep diagnostic identifiers, severity, type text, ordering and source ranges stable.

### Migrate the public surface together

| Existing surface                                                       | Migration                                                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Discovery and registry `getTemplateBindingSemantics`                   | Remove both lookups. Consumers that need Lit analysis use `createTemplateAnalysisSession(registry, options)`. |
| Engine `TemplateBindingSemantics` and `BindingValueClassification`     | Remove engine exports. Keep policy details internal to the core.                                              |
| Engine `BooleanBindingCompatibility` and `EventListenerCompatibility`  | Move their definitions to the core and preserve the existing core export names and literal unions.            |
| `FrameworkStrategy.templateSemantics` and `FrameworkTemplateSemantics` | Remove the hook and engine implementation. Preserve framework discovery and indexing.                         |

Keep existing generic registry operations for non-template callers. The core template session obtains the internal context associated with its registry through the core project session. No public checker getter, caller-supplied native context or additional framework selector is required.

## Risks / Trade-offs

- **A stale view survives a refresh.** Test an allowed enrichment followed by a competing refresh. Gate real checker calls around edits, scope changes, cancellation and shutdown. Verify exact disposal counts at retention bounds zero and one.
- **Behavior changes while moving code.** Compare public results on the same fixtures, including failed lookups, project references and opaque member successors. Retain the standalone engine tests.
- **Duplicate requests or runtime dependencies.** Check RPC counts, transferred bytes, source fetches, hot cache behavior and packed consumers. Confirm only one final checker is used per operation.

## Migration Plan

Use one PR for [#44](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/44) with two independently verifiable implementation commits.

1. Start from the merged collector split. Characterize existing behavior and record the local sequential performance baseline.
2. **First commit.** Implement both context ownership paths, checked member access and coordinated publication. Verify the shared checker and lifecycle with the current adapter before switching any binding callers.
3. **Second commit.** Move expression and binding checks, switch callers and remove the adapter. Update package guidance and verify standalone and embedded consumers, template outputs, host integration and performance.
4. Merge both stages together. If rollback is necessary, revert the combined change to the collector split. No persisted data needs conversion.
5. Resume [#34](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/34) separately after review. Take a new baseline on the resulting sequential implementation.
