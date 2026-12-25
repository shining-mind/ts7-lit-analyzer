# Design

## Context

The runner compares pooled p95 values, then repeats noisy or directional results once. Several consecutive keypresses in one process can dominate the pooled tail. Repeating that pattern in a different process can trigger a false confirmation.

## Goals / Non-Goals

Preserve the measured percentiles and let reviewers see why a signal lacks support. Keep the existing trial count, median calculation, dispersion checks, resource policy and reporting-only PR mode. No per-revision performance limits apply.

## Decisions

- Keep per-series signals and the schema intact. The verifier on the base commit checks the exact signal objects. Derive pair evidence from samples when combining series and displaying deviations. Saved report replay preserves the original verdict.
- Use nearest-rank p95 for both pooled and session samples. Below 20 observations the session statistic is the maximum. Display the pooled signal as informational in that case, even if the combined sample count exceeds 20.
- Count each independent process pair once. Require direction agreement in at least 75% of all pairs, matching median voting. Ties give no support. The existing relative and absolute filters apply to the pooled delta. Check both series for the same statistic on the same operation. Keep an independently confirmed median decisive.
- Keep the base verifier authoritative. A different confirmed operation cannot waive unresolved tail evidence when deciding approval.

## Risks / Trade-offs

Short series cannot independently confirm a tail change. Reviewers retain the values, and sustained median changes remain detectable. This deliberately conservative policy can delay a conclusion for a real but rare stall. Increasing repetitions changes the workload and requires separate calibration.
