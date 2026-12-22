# Tasks

## 1. Establish comparable controls before runtime changes

- [x] 1.1 Orchestrator — record the full starting SHA with `git rev-parse HEAD`, confirm the worktree and outstanding changes, verify the pinned Native Preview archive and prepare the isolated fixtures. Identify the sequential CLI and editor paths on that revision.
- [x] 1.2 Agent — add a repeatable large-project driver for one and many selected CLI consumers, including shared and disjoint tags. Preserve the sequential path as a control. Document the command, cold and warm boundaries, peak memory sampling and separate checker and rule counters. Test fixture selection, output equality and counter attribution with `node --test tests/performance/*.test.mjs`.
- [x] 1.3 Agent — prepare a separate Native Preview driver for one and four open consumers. Give A–D distinct initially lazy components. Trace actual rule entry by file and generation, including retries, independently of client request counts. Verify the fixture and document how to run both paths on equivalent projects after a single edit. Hand both drivers back before runtime work.
- [x] 1.4 Orchestrator — run the sequential drivers, `pnpm perf template edit large`, `pnpm perf cli editor` and the harness smoke comparison `pnpm perf:compare --base <starting-sha> --pairs 2 template` serially without competing jobs. Record the observed four-file order, final generation, single-file controls, timings, variability, memory and transfers outside version control. Confirm the baseline before releasing runtime work.

## 2. Add the core operation

- [x] 2.1 Add the typed `analyzeFiles` entry to the shared template session, update typed substitutes and document the contract in the core README. Verify the exported types, single-file compatibility, duplicate positions, empty selections and ordered results with public API tests.
- [x] 2.2 Admit the complete selection before extraction. Cover eager and lazy sessions, cold and warm scope, imported project sources, dependency rejection after a valid input and a file outside the supplied scope. Assert no partial scope on invalid input and no template extraction for unselected declarations.
- [x] 2.3 Prepare files in bounded groups and deduplicate policy-dependent component requirements across the full selection. Verify shared tags, a distinct tag first seen beyond the group limit, unrelated indexed components, CSS, suppressed findings and a configuration diagnostic in a file without a template. Compare with independent single-file controls.
- [x] 2.4 Run rules on the adopted final view with bounded independent file work. Assert one pass per distinct input in the four-consumer fixture, no earlier pass before enrichment, equal-offset isolation, out-of-order completion, repeated calls and a fresh result after editing one binding. Check peak active work in both phases.
- [x] 2.5 Publish all results and pending documents together. Test `current()`, projection for every result and rejection of foreign documents. Pause preparation and checks, cancel before dispatch and during work, fail a sibling, force same-snapshot external enrichment and replace the snapshot. Assert no partial cache or result publication, retained reads through disposal and successful live retry.

## 3. Adopt the operation in the CLI

- [x] 3.1 Replace the selected-file loop with one core batch. Update the CLI observation hook and verify one ordered call for overlapping inputs, stable file counts, issue filename fallback and exclusion of imported templates. Document the selection and reporting guarantees.
- [x] 3.2 Compare code, list and Markdown output with the sequential control for mixed errors, warnings, incomplete coverage and no findings. Include CRLF and non-BMP text. Inject a late failure after a sibling finished. Verify stdout, stderr, exit codes 0/1/2 and exactly one disposal on success and failure.

## 4. Verify the shared server path

- [x] 4.1 Exercise the public server session through the driver in the real Extension Development Host. Verify the pinned SDK and one pass each for A–D on the same final generation before and after a single edit. Compare actual file results with the sequential path after its necessary retries, including cancellation and a superseding update. Keep this functional check independent of timed runs.
- [x] 4.2 Check the current base for #70 before final integration. If available, rebase and test the refreshed server lifetime in both arms. Otherwise verify independent opens on the existing API and record the remaining refresh check for #8. Document the driver and the distinction between core verification and production editor adoption.

## 5. Integration and measurement

- [x] 5.1 Agent — run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm exec openspec validate --all --strict` and `pnpm test` with Native Preview. Confirm real host, packaged CLI, installed VSIX and CLI parity checks ran. Report failures and skips separately and return the worktree for measurement.
- [x] 5.2 Orchestrator — repeat the controls from 1.4 with the same harness and compare sequential and batch paths serially. Run `pnpm perf:compare --base <starting-sha> template edit large` and verify the reported SHA. If the harness or server lifecycle changed, remeasure a comparable base and identify both revisions. Report cold and warm deltas, variability, single-file regressions, rule passes, checker round trips, transfers and peak memory with attribution limits. Investigate threshold crossings before acceptance.

## 6. Review after integrating #70

- [x] 6.1 Reproduce a competing enrichment of every requested ID on a resident server project. Reject the losing batch before it can adopt another operation's generation. Assert no cache or result publication and a successful live retry.
- [x] 6.2 Check the same race for property completion. Preserve the cancellation signal and earlier immutable analysis. A fresh request must see the winning enrichment.

- [x] 6.3 Prevent repeated transfers of the same large declaration source during cold batch enrichment. Verify one enrichment, bounded parallelism, consistent final results and a functional regression that counts source requests.

The refreshed baseline is `6ea6f35ee52ab1d86a7ded07e95b41011f0b7d58` including [#70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70). Compare both paths using the same resident lifecycle on this base in 5.2. The original independent-open measurements predate that change.

## Workflow follow-up

- Coordinate production use in scheduled and provider-triggered editor checks under [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8) after [#70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70). Keep project refresh, version checks and accepted publication in the host.
