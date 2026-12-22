# Design

## Context

`ServerAnalysis.analyze` releases the resident server project before `synchronizedProject` opens a candidate. Each attempt builds a `ProjectContext`, registry, project-wide registration index and template session before comparing source text. The supplied-program path fixes the scope at initialization. Its overlay and scope mutation guards protect the external server.

The engine already has graph reuse, affected-file propagation, record invalidation and lazy reference successors for overlay updates. The editor needs the same guarantees when Native Preview supplies the next canonical program. See [#70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70).

## Goals / Non-Goals

Keep one logical registry alive for each resident owner. Make a change of snapshot routine, with reuse decided per piece of evidence. Preserve the separation between configured roots, program membership, discovery scope and open template inputs.

Keep the scheduler, cross-project trigger policy, coverage reporting and final-generation template checks intact. No second compiler, server writes, private protocol hooks or guarantees about TS7's internal update complexity. Rebuilding the core's lookup maps from retained records is acceptable. Measure that cost separately from class collection.

## Decisions

### 1. Refresh through the server owner

Keep `openProject` for independent callers. Add a refresh operation for an existing server project, with the current input set, cancellation and host-neutral source expectations. Use the same validation path for cold opens and refreshes. The editor checks workspace and runtime ownership. The core connection acquires the lease and verifies the canonical association and each input's default project on that lease. The embedded boundary accepts a prepared replacement program. Keep the public discovery overlay restrictions for supplied programs. Calling `enrich` alone cannot change membership.

Use the current runtime's residency slot. Prepare a candidate within the existing registry mutation stream, without opening a second resident registry. Serialize refresh and enrichment and recheck the predecessor generation before commit. Independent opens, including two opens of one native project, own separate registries.

### 2. Establish change evidence on the canonical lease

The pinned TypeScript 7.1.0-beta async client accepts `getCurrentLanguageServerSnapshot(undefined, baseSnapshot)`. Its implementation uses response changes for source caching. The public `Snapshot` does not expose a changed-file list and `getSourceFileMetadata` has no content version. Treat the response base as an optional transport optimization. Verify it against an independent canonical read on the real pipe before relying on its cache. Never infer an unchanged program from a repeated project ID or unchanged tab versions.

1. On the candidate program check required consumer text and available tracked or restored contributors before graph construction. Preserve BOM handling, path identity and the distinction between absent unrelated files and required sources. Report a synchronization mismatch separately from transport failure. Let the host retain its bounded retries and cancellation.
2. Compare canonical program membership, configured roots, compiler options, project references and relevant source metadata with the predecessor. Compare canonical source content for potentially contributing files, including unopened modules, declarations and global inputs. Use bounded reads and immutable content evidence from the owned snapshots. Reuse earlier reads on the same lease. Never treat a tab event list or disk timestamp as a complete change set.
3. Validate resolution evidence separately. An unchanged import can change target even when membership is identical. Check recorded resolution inputs, modes and target identity against the candidate program where necessary. Recheck unresolved and ambient edges on relevant changes. Use authoritative resolution checks for uncertain edges and count those checks separately from actual edge reuse.
4. If changed inputs cannot be bounded safely, rebuild affected graph or index data, up to fresh discovery on this program. If the program itself lacks required evidence, preserve its incomplete or failed outcome. Exercise fallback explicitly. The ordinary scope-extension and template-edit controls must take the reuse path.

### 3. Stage discovery without mutating its predecessor

Pass the supplied candidate as the initial program to the snapshot factory. Use the previous scoped and index graphs separately. Recompute reachability and provenance from current roots. Keep verified module edges and neutral registration facts. For a template-only edit in a consumer with no change to discovery evidence, compare the affected module's discovery inputs and retain the other index entries. A literal edit can still shift declaration or registration ranges. Reject the fast path if those inputs change. The existing rename optimization alone cannot establish this case.

Compute affected records from changes and reverse dependencies in both graphs, including implementation/declaration pairs, referenced bases, member configuration and cross-file registration targets. Compare old and new index evidence by declaration identity to catch newly added registrations that the old record never mentioned. Refresh inherited documentation and affected metadata. Keep unchanged indexed and enriched record objects. Stage independent maps, invalidation state and lazy query tracking so a failed refresh cannot delete predecessor data. Avoid carrying checker objects, AST-bound strategies or pending lookups into the successor.

Use current consumers for scoped reachability and template admission. Retain verified discovery evidence while it belongs to the current project index. Closing B cannot add B as an artificial root or cause further template checks for B. Recompute scoped issues from current evidence. Keep the existing accepted-publication comparison for coverage.

### 4. Commit once and retire safely

Recheck all captured text expectations, including contributors identified during preparation, before committing. Capture the host revision and cancellation across awaits. Give each successor a fresh semantic context and unambiguous snapshot identity within the logical project. Register lazy resolvers only for retained member origins. Each lookup uses the successor checker. Expression references expire with their snapshot.

Publish context, discovery result, active scope and registry generation together without an intervening await. Preserve the core's synchronous view derivation from committed results. Reject obsolete candidates before commit and release only their resources. After commit, retire the predecessor through read retention even if cancellation arrives. Ensure the initial supplied lease is no longer pinned by a permanent context field. Repeated refreshes must not accumulate old programs. Drain normally on disposal and preserve the interrupted-pipe shutdown path.

Registry commit and editor publication have separate guards. A failed pre-commit attempt leaves the previous pair intact for reuse. The host still withholds stale results. A newer edit after commit can invalidate publication without rolling back that commit. Check the complete document set, ownership, revision and final generation before publishing Problems or updating coverage.

## Risks / Trade-offs

- Verification may cost more than recollection → measure source transfers, resolution checks, indexing, class collection, latency and memory separately against the same starting revision.
- Global declarations or package redirection can escape an import-only graph → compare against independently opened fresh projects and force an uncertainty case with unchanged importer text.
- Shared mutable state can corrupt the prior generation on cancellation → pause before commit and during retirement, then check earlier views, query eligibility and exact lease releases.
- API behavior can differ across SDKs → record the actual SDK and pipe observations. Support a canonical read without a response base. Report any inability to demonstrate required reuse as a blocker.
