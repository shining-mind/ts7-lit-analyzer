# Proposal

## Why

[The first calibration](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/actions/runs/51697203481) compared the same commit twice. Bursts in one editor session per series produced a confirmed keypress regression. A pooled percentile can concentrate several slow observations from the same process.

## What Changes

- Keep pooled p95 deviations visible in saved reports and pull requests.
- Require a meaningful session percentile and agreement across independent pairs in both series before a tail can confirm a direction.
- Keep the median and memory policies, sample counts, retry limit and human decision unchanged.

## Capabilities

### Modified Capabilities

- `package-testing` requires independent support for a sustained tail change.
- `performance-review` displays the supporting evidence and verifies it from samples.

## Impact

Part of [#95](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/95). Only comparison, reporting and verification tools change. Existing report data stays readable. The analyzer, CLI product, extension and workloads are unaffected.
