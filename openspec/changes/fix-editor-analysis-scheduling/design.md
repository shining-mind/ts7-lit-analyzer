# Design

## Context

`AnalysisScheduler.schedule` assigns `runtime.due = immediate` on each edit. Enqueuing work clears both timers. A later edit can undo readiness while the queue is busy, and `EditorAnalysisCoordinator.execute` then clears pending state when it sees a turn that is no longer due. The coordinator also awaits residency and routing before `ProjectRunExecutor` captures the run. A revision can change during either await.

The server path in `updateSettings` invalidates every resident project even for changes to scheduling intervals alone. The extension's existing feature path can already bring pending work forward before reading a view.

## Goals / Non-Goals

Preserve one runnable successor across edits, including during admission, while keeping existing freshness checks. Keep the shared queue, project routing, residency limit, cross-project reconciliation and Native Preview ownership unchanged. Maximum wait bounds postponement by typing. Queue occupancy and native execution still affect response time.

## Decisions

### Separate pending work from the revision it will use

Track one pending request per runtime with a stable identity across coalesced edits. Keep the latest revision and inputs mutable until run capture. The first edit arms the maximum wait and trailing debounce. Further edits replace only the debounce until either timer expires or an eligible provider advances the work. Once due, clear both timers and arrange a single queue turn. Subsequent edits update the revision and supersede obsolete work without demoting the request.

A queued callback must still own its request before changing any state. Use the same admission path for timer, provider, immediate trigger and test drain requests. A boolean fix to `due` alone could strand work if the revision changed during a routing await, or let a stale callback clear a newer request.

### Consume readiness at run capture

Recheck ownership and revision after asynchronous residency and project lookup. If only the revision changed, keep the same due request and retry admission on the serialized queue without a timer. Allow at most one outstanding retry. If routing changes, use the existing reassociation path. A current routing failure ends the attempt through existing error handling.

Consume the request synchronously with input capture before starting session work. A later edit now starts a fresh pending request and logically cancels the previous run. Save and close invalidate obsolete requests and reconcile immediately. Switching to `onSave` with dirty inputs, eviction and shutdown retire obsolete requests and timers together. Never let a retired callback consume a replacement request, even if the same runtime is reactivated.

### Keep timer settings independent from semantic invalidation

Compare all effective coordinator settings before the server invalidation path. When only scheduling intervals change, store the new values and keep running timers, queued work and accepted views intact. A later edit rearms debounce with the new value. The next fresh burst picks up the new maximum wait. Recalculating deadlines on a configuration event could extend a user's current wait or start work without an edit. Preserve existing behavior for trigger, instrumentation and residency changes, including mixed updates.

### Separate provider cancellation from shared analysis

Keep the existing eligibility checks before advancing pending work. A current request under `onType` can make the shared request due once. Serialize its read after the analysis and recheck cancellation, document lifetime, revision and accepted state before returning. Cancelling a provider abandons its reply. Cancelling the shared run with that token would also deprive Problems and other consumers of the update.

## Risks / Trade-offs

- A duplicate timer or queued callback could clear newer work → test replacement, eviction and reactivation with delayed callbacks and assert run counts.
- An eager test drain or provider could hide a missed deadline → in the deadline regression observe queue admission directly before calling any helper that forces pending work due.
- Wall-clock assertions are noisy in VS Code → control expiry in scheduler tests and use an explicit queue barrier, event order and latest-version diagnostics in the real host.
