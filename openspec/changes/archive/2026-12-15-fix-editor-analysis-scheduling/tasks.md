# Tasks

## 1. Reproduce the missed deadline

- [x] 1.1 Before editing runtime code, record the implementation checkout's full starting SHA with `git rev-parse HEAD`, verify the pinned Native Preview archive and run `pnpm perf editor` serially. Keep measurements outside version control.
- [x] 1.2 Add a controlled-clock regression with debounce 400 ms and maximum wait 500 ms. Hold an earlier operation, edit at 0, 190 and 380 ms and release after 500 ms. Repeat with an extra edit after expiry just before release. Demonstrate the failure on the starting revision. Assert one start with the latest inputs before advancing time again, then advance past all timers and assert no duplicates.
- [x] 1.3 Reproduce both sequences in the real Extension Development Host with Native Preview. Hold an earlier operation, observe expiry and trace the next queue turn without forcing a drain or invoking a provider. Verify the latest diagnostic, run count and absence of concurrent mutations. Record the pre-fix difference using event order.

## 2. Preserve due work across edits

- [x] 2.1 Coalesce edits into one pending project request. Make timer expiry and queue admission idempotent. Verify both sequences from group 1, repeated edits after expiry, ordinary debounce and a fresh deadline for edits after run capture.
- [x] 2.2 Cover edits during asynchronous residency and routing. Keep due work eligible until capture, reject stale replies and verify the latest revision starts once without a new timer. Verify current routing failure terminates the attempt.
- [x] 2.3 Retire obsolete callbacks on save, close, trigger changes, eviction and disposal. Test waiting and due states, including reactivation before an old callback runs. Check immediate reconciliation, deferred dirty edits under `onSave` and absence of stale publications or duplicate runs.

## 3. Settings and providers

- [x] 3.1 Apply interval-only settings changes without invalidating projects. Test each interval and both together while idle, waiting, due and executing. Check original deadlines, rearmed debounce and the next burst. In the Extension Host verify two projects retain Problems and hover with zero extra project opens or analysis starts. Check mixed changes still apply trigger, timing instrumentation and residency policy.
- [x] 3.2 Route provider promotion through the same pending request. Test hover, completion and definition sharing one run, stale versions, cancellation before and after promotion and deferred `onSave` edits. Verify a cancelled request returns nothing while shared diagnostics remain current and other live requests can succeed.
- [x] 3.3 Update the extension README with the tested scheduling, live interval and provider behavior. Check the documented defaults against the extension manifest and distinguish scheduling delay from completion latency.

## 4. Integration checks

- [x] 4.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with Native Preview and `pnpm exec openspec validate --all --strict`. Verify both the real host and controlled-clock regressions ran. Report failures and skips separately.
- [x] 4.2 Repeat `pnpm perf editor` under the same conditions as 1.1. Compare edit-to-Problems and provider latency, variability and client counters against the recorded starting revision. Investigate threshold crossings and report the two queue sequences separately from the benchmark.
