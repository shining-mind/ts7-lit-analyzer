# Design

## Context

The CLI currently counts diagnostics in the analysis loop, stores two failures as strings, checks for errors again in the command and recounts warnings in the renderer. The same renderer serves the batch performance replay and tests that construct reports directly. The package root exports no runtime API.

## Goals / Non-Goals

Keep policy private to the CLI and independent of presentation. Preserve the selected set, full batch, fail-fast scope collection, core diagnostics, issue attribution and session disposal. Defer grouping and source-read changes to #106. Leave project settings and shared APIs alone.

## Decisions

- Accumulate checked files, severities and separate coverage issues as results arrive. Evaluate the policy against these totals at file boundaries for fail-fast and at completion for the ordinary batch. Keep only the current decision. Recounting a growing prefix could cause quadratic work.
- Represent errors, exceeded warning limit (with the limit) and required incomplete coverage as distinct data. A nonempty set yields status 1. Share the decision with debug logging, the summary and the command. Format optional explanations at the presentation boundary and keep errors in their existing summary. Disabled analysis bypasses selection and publication and uses the incomplete policy without inventing a file or issue.
- Require the outcome in internal reports. Update synthetic reports with independently known expectations, including the verified error-only batch replay outside timed sections. The replay must still work against the original renderer. An optional outcome would leave a second production calculation in place.
- Decide the process status after successful output. Preserve config and input protection, atomic file replacement and cleanup. Surface stdout write errors through the command failure path as well. A failed stream cannot retract bytes already accepted by the consumer.

## Risks / Trade-offs

- A later registration could disappear from the early run. Keep full scope admission and prove the bad write resolves against C with the rule enabled.
- Quiet or combined failures could obscure a reason. Compare structured outcomes with literal expectations and assert actual stdout, stderr and destination bytes independently.
- An updated renderer contract could invalidate historical comparisons. Keep the replay compatible with both report shapes and compare the affected workloads in a single paired run.
