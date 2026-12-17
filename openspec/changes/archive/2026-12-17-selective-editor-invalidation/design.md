# Design

## Context

The coordinator currently aborts every resident on an edit and uses one `deferred` flag for execution and providers. `RunAcceptance.isCurrent` compares the entire tracker on every read. Changing scheduling alone would still reject an independent project's accepted run. The server path already checks all tracked text, restores closed files and commits a synchronized successor through #70. The extension watches configuration files, but an ordinary dependency edit without a tab has no corresponding wake-up.

## Goals / Non-Goals

Preserve independent results continuously while keeping the complete input checks, serialized mutations, maximum wait, publication and residency guarantees. Cover both open overlays and changes on disk. Keep the existing project-wide unit of publication. A successor still requires current checks for its consumers. This change introduces no reuse of template results across generations, new rule behavior, warm provider cache or general optimization of library transfers.

## Decisions

### 1. Derive influence from the committed program

Expose immutable input evidence through the core server entry point. Prepare it from the same canonical project used by `openProject` and `refreshProject`, and publish it with the corresponding program. Include canonical source membership, configured roots, configuration and reference identities, and known contributing or resolved paths. Reuse membership information already collected during refresh where possible. Retain normalized identities and completeness information only. Keep native objects within the lease and editor events in the extension.

For each resident classify each input change as contributing, excluded or uncertain. Check ownership and the union of known prior and current paths. An ordinary content edit to an existing file can be excluded for a separate, stable configured program when the path is outside its complete membership and contributor set, reference and alias relationships are accounted for and there is no intervening structural change. Shared roots, global augmentations, re-exports, referenced sources and registrations can affect consumers without a direct import. Default project IDs, directories, template selection and absence from the import graph alone are insufficient.

Treat unknown paths, ambiguous symlink or case identities, incomplete reference information, unstable inferred ownership and changes to possible resolution targets conservatively. For creation, deletion, rename, configuration and package resolution changes, revisit membership and default associations wherever prior exclusion may no longer hold. While a new proof is pending, include possible newly admitted inputs. A rejected candidate cannot narrow the previous evidence. If an event arrives during preparation, validate exclusions against the candidate as well or reject and reconcile again.

### 2. Separate complete desired inputs from the work each resident needs

Keep `DocumentTracker` as the single record of tabs and lifetimes. Classify each transition for all residents, including inputs without a template association such as declarations. Maintain dirty reasons, pending external changes and a revision per runtime. Invalidate affected results synchronously before asynchronous routing or reads. Abort only affected work, withdraw only its obsolete findings, and retain coverage for comparison with the next fully accepted publication. An excluded change preserves the current lease, deadlines, revision, in-flight work and accepted results.

Under `onType`, use the existing coalescing scheduler and due-run rules from #69. Under `onSave`, defer affected residents without mutating overlays. An eligible tracked open, save or close reconciles outstanding deferrals against the full latest state, including dirty inputs from other projects. Immediate reconciliation can skip a proven unaffected resident. A provider or disk event cannot release a deferred unsaved change. Trigger changes recompute deferral per owner. Interval-only changes keep their existing semantics. Never wake an evicted project to broadcast a change.

Capture every tracked input for synchronization, including those outside the selected consumers. For the server path, replace the unconditional tracker-size and version veto with checks of all differences against the run's evidence and current owner. Preserve lifetime, version, dirty state and text checks for every possible contributor, including additions and removals. Check these guards at admission, precommit, project publication and the last asynchronous boundary before returning a feature. Carry a request's owner and revision through that boundary, validating any enrichment against its own final view. Keep the separate spawned path's existing guards.

Check every output document before changing Problems or coverage. Cleanup must still own the affected publication before deleting its entries. A late cancellation, error, enrichment or stale request must never clear a successor, including when a URI has been reassociated.

### 3. Observe external changes independently of tab tracking

Extend the configuration watcher path with shared file change, creation and deletion notifications for relevant workspace sources, declarations and resolution inputs. Cover known external contributors with scoped subscriptions where needed. Share watches by directory and filter by canonical paths and membership. Include inherited configurations, project references and new files that could affect root selection or resolution. Retain a parent watch through deletion and replace subscriptions without gaps on refresh. Release unused subscriptions on eviction, replacement or shutdown. An unrelated background text model supplies neither an event source nor a template root.

Subscribe before accepting input evidence and reconcile events received during startup or replacement. Record a per-path change sequence before disk I/O, coalesce duplicate save and file notifications, and discard older reads. A dirty tracked buffer wins over disk. On close or discard, read the restored file. For clean inputs reconcile the tracked text and disk expectation together. A delete requires evidence of absence. An I/O error cannot establish deletion. Verify the latest relevant disk inputs on reactivation even if an event occurred during eviction.

### 4. Require the candidate to reflect the change

Carry text and explicit absence expectations separately through the existing server synchronization boundary. Apply the same BOM and path rules as `createSourceValidator`. A contributor known to have changed must match on the candidate or have verified evidence that it left the program. Check configuration and resolution effects against the canonical project when membership changes. Recheck after discovery when additional contributors become known. A file notification, a newer snapshot ID or an unchanged consumer alone cannot establish synchronization.

Reuse bounded, cancellable retries in `synchronizedProject`. Release mismatched candidates between attempts. Distinguish persistent lag from transport failure, retain pending changes for recovery, and never write Native Preview buffers. A new relevant event or eligible trigger can retry. Use a separate read-only canonical observation in the real host to establish when the server sees a disk edit. Run a second case without that observation to exclude accidental wake-ups from the probe itself. Do not rely on an undocumented server notification or continuous polling.

## Risks / Trade-offs

- Incomplete evidence can cause extra work → preserve correctness with conservative invalidation and prove the independent case with zero additional template calls.
- File events can race Native Preview or arrive twice → exercise delayed, duplicated and reordered events, atomic replacement and sustained mismatch. Verify automatic recovery on the pinned SDK before claiming support.
- Instrumentation can perturb counts → capture starts, actual checks, synchronization attempts, accepted publications and transient diagnostic removals separately in tests. Keep normal logging free of new timing or source data.
- Subscription and evidence growth → bound retained state by resident ownership and active changes. Test repeated eviction and disconnect with work pending.
