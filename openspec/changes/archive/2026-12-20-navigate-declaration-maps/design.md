# Design

## Context

The [proposal](proposal.md) covers the navigation portion of [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62). The existing HTML definition result already selects the declaring base or documentation owner and supplies UTF-16 spans. The provider reads that file through the current project lease. The [metadata study](../../../docs/research/2026-12-17-declaration-metadata-recovery.md) shows that a decorator-only edit can leave declaration bytes unchanged. The existing built fixture emits declarations without enabling declaration maps.

## Goals / Non-Goals

Keep F12 useful across linked and installed builds. Preserve the canonical link on every local verification failure. Keep mapped text outside discovery, assignability, CLI input selection and template analysis. Do not follow implementation maps, execute dependency code, crawl adjacent projects or introduce new CSS targets.

## Decisions

### Resolve each existing link at the editor boundary

First construct the validated declaration link exactly as today. For a local `.d.ts`, `.d.mts` or `.d.cts` target, inspect the actual declaration text from the current view for a trailing map directive. A guessed sibling can belong to a different build. Start from the declaring file and identifier, including a base reached through a barrel, mixin or intersection. Leave ordinary source and event dispatch targets intact. Preserve every distinct final link in provider order, with the original template selection. A local failure affects only that link. Loss of request ownership invalidates the entire response.

### Resolve bounded local inputs

Resolve one external version 3 map relative to its declaration. Decode the generated name's exact segment against the selected source index. Resolve relative roots against the map directory and respect absolute local roots, encoded paths and local file URLs. Validate the optional generated file identity and reject conflicting directives, invalid indices, unsafe coordinates, inconsistent segments and unsupported formats. Never use a nearest preceding segment across an unmapped gap. Prefer a maintained decoder such as the already locked `@jridgewell/trace-mapping` as a pinned direct extension dependency if needed. Verify the bundled license.

Allow regular local files in the resolved package or workspace roots, including the physical root of a linked dependency. Check paths before reading and enforce containment after symlink resolution. Reject network locations, virtual schemes and links escaping those roots. Never fetch sources or materialize embedded source text as a document. Enforce finite per-file, aggregate request and decoded mapping limits before allocating large results. Document and test the chosen thresholds. Share work across repeated targets. On unsupported or excessive inputs retain the declaration.

### Prove the location separately from the installed binding

Use the generated name's real line and UTF-16 column. Confirm the mapped name and enclosing declaration against current source syntax, including the declaring owner, member kind and any associated documentation tag. Require unambiguous spans for both the complete target and name. An unmapped JSDoc name keeps its original declaration link. An adjacent class mapping alone cannot establish that name. Derive full original ranges from syntax so decorators and method bodies survive declaration emit. Never find a name by text search.

Use a narrow operation on the existing core server connection for syntax verification. The pinned TS7 client exposes independent source-file leases and recovery already uses them for JS. Verify the relevant source and documentation cases in the real host before relying on them. Keep URI and map handling in the extension and return only serializable spans. Dispose temporary leases on every exit. A new checker project would mix unrelated ownership and increase cold cost.

A verified location answers where the field is declared. Only installed evidence determines which template names resolve. If an unbuilt alias edit leaves the exact same field verifiable, F12 on the installed alias can still select that field. If the edit shifts the identifier beyond the reliable mapping, keep the declaration link. Do not compare decorator semantics during navigation or infer a new alias from source.

### Keep navigation state separate

Prefer current file-backed buffers over disk and exclude virtual documents sharing a path. Track document lifetime and version, package and resolved path identity, and disk revisions for the map and original. Validate inputs and request currency again before return. If only navigation evidence changes, retry once within the budget or return the still-current declaration. If the consumer view, origin or cancellation state changes, suppress the answer.

Use a bounded cache scoped to the owning server lifetime. Key verified spans by canonical declaration evidence and validated navigation inputs. Check file identity and change metadata, including replacements and link redirects. Invalidate on relevant edits, removal and recreation. Recheck uncertain inputs and previous misses. Release entries and subscriptions on eviction or restart. Keep sharing within a request independent of persistent caching. A map-only change must never trigger dependency discovery solely for navigation.

## Risks / Trade-offs

- Some compiler maps omit precise JSDoc or accessor segments. Exercise real emission and controlled exact segments separately. Keep declaration fallback whenever ownership cannot be proven.
- An equally spelled name can exist in another class. Verify enclosing ownership and conflicting positions, including generated and original columns after non-BMP text.
- A readable map can refer to an unavailable authoring tree. Preserve the existing declaration link and avoid noisy coverage messages.
- Large maps and repeated F12 requests can increase memory and latency. Measure cold and warm work with multiple consumers and verify bounded retention.

## Migration Plan

Ship navigation, tests, notices and documentation together. Existing core definition results and persisted settings stay unchanged. Removing the optional mapping step restores the original declaration links.
