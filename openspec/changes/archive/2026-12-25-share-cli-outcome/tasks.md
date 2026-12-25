# Tasks

## 1. Preserve command behavior

- [x] 1.1 Extend the A/B/C fixture and run built CLI tests on aa3b226 before runtime edits. Verify both stop points, quiet totals, combined reasons, a clean run, disabled settings, streams, files and protected inputs.
- [x] 1.2 Exercise a failed stdout write with a policy failure and record the original process status.

On aa3b226 the eight selected compatibility tests passed. Closing the reader of the Playground CLI report returned 1 and left stderr empty. The regression test requires 2 and a stdout error message.

## 2. Share the policy result

- [x] 2.1 Accumulate once per file and evaluate structured reasons. Compare full and early outcomes for equivalent completed results including independent coverage, warning thresholds and combined failures.
- [x] 2.2 Use the same result for stopping, logs, status and all renderers. Check code, list and Markdown output and update direct callers including the batch replay. Confirm equivalent behavior on the default batch and preserved issue attribution.
- [x] 2.3 Propagate publication failures as status 2. Verify failed writes, cleanup, disabled analysis, prior destination bytes and skipped file protection. Document the verified BD-9 resolution in the architecture notes.

## 3. Integration

- [x] 3.1 Run the CLI suite, build, typecheck, lint, formatting and strict OpenSpec validation. Verify compatibility with the workspace tests.
- [x] 3.2 Compare affected scenarios against aa3b226 with paired measurements and review latency, memory and work counters. Confirm the performance replay uses unchanged measurement boundaries.
- [x] 3.3 Resolve verified independent review findings and recheck affected scenarios.

## Workflow follow-up

- Sync and archive after verification, then validate all specifications.
