## Context

The earlier paired runner builds core and discovery twice and copies four files into each build. It reads the live reference workspace through the caller's working directory. Single-run host drivers choose their own profiles and combine timing, counters and output formatting. A single failure can prevent all machine-readable output.

## Goals / Non-Goals

Use the same measurements for local investigation, pre-task checks and future CI. Preserve existing assertions, repeat counts, isolated desktop sessions and offline reproduction. Keep Vitest in charge of functional tests. Keep manual historical evidence separate. This change adds no production hooks or CI approval policy.

## Decisions

### One trial contract

A registry binds each name to its product, actions, repeat count, required observations and applicable budgets. A trial returns raw millisecond samples for named operations or separate observations. The orchestration layer orders sessions, handles failures, retries noisy comparisons and formats output. Setup, compilation, assertions and instrumented processes stay out of latency samples unless the measured action itself is startup. An operation with only work or memory observations gets no invented time.

Use the reference workspace for current user flows. Share the saved Catalog update and its expected results with E2E. Keep controlled counter, unopened registration, packaging and scaling cases where the full app cannot isolate the variable. Existing one-off historical studies retain their documented entry points. Run real providers in independent profiles. Poll only for expected readiness, never accept an earlier result.

### Isolated builds and immutable inputs

Capture the working product sources including uncommitted changes, independently of the measurement harness. An explicit local snapshot preserves that state for a later comparison. Capture the current measurement sources, helper modules and prepared reference once for both builds. A reference-only edit therefore affects both sides. Resolve workspace imports within the selected build and share only pinned external tooling. Reject incompatible resolution inputs, missing artifacts and incompatible instrumentation. Use temporary directories with cleanup on failure. Keep persistent local captures and output outside tracked sources.

### Selection and reports

Support explicit names, the existing focused default, all current scenarios and an affected set derived from the two endpoints. Expand changes through the package dependency graph. Broaden unknown impact. Preserve an explanation for every omission. Offer a selection preview without build or editor startup.

Use a versioned JSON document as the source for every presentation. Redirected output defaults to JSON. An interactive terminal shows a compact summary. Both commands accept an explicit format, and the standalone renderer consumes a saved document or standard input without importing the workload registry. Present median changes as the median of paired differences. Present p95 changes as differences between pooled percentiles in a separate table. Keep raw samples, observation details and all retry decisions available in JSON.

Each time series uses one median per session, paired changes in milliseconds and percent, median absolute deviation and pooled p95 for repeated operations. Treat thresholds as investigation signals. Require both a meaningful absolute and relative change, paired agreement and confirmation in a fresh series. Conflicting, short or excessively noisy comparisons remain inconclusive. An invalid result, a violated work budget or failed execution takes precedence over speed. Single runs report observations and checks without a relative verdict. Keep raw samples, identifiers, reasons, attempts and commands for repeatable review. A human accepts or rejects a performance trade-off.

## Risks / Trade-offs

- Isolation costs disk and setup time. Exclude preparation from measured intervals and reuse a frozen input across the run.
- Pinned editor prerequisites and internal hooks can change independently. Surface unsupported combinations and keep failed reports reproducible.
- Small differences and tail noise can mislead. Retain the underlying measurements and never turn a missing sample or an unsupported counter into a zero.
- More product scenarios make a full run expensive. Keep focused checks available, with transparent selection and no automatic legacy dependency.
