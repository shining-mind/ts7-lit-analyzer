# Tasks

## 1. Paired comparisons

- [x] 1.1 Cover short bursts, direction agreement, independent confirmation and unchanged median behavior. Implement shared p95 evidence and verify verdicts from raw samples.
- [x] 1.2 Display support in the terminal, Markdown and the collapsed PR comment. Verify saved-report compatibility and document the decision rule.

## 2. Validation

- [x] 2.1 Replay the original calibration, check the CLI entry points and run the applicable suites and strict validation. Link additional same-revision runs for follow-up under #95.

## Calibration evidence

The [original same-revision run](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/actions/runs/51697203481) provides the regression case. Reassessing its raw series changes only the editor typing verdict to inconclusive. The [second](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/actions/runs/51777770521) and [third](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/actions/runs/51777773931) runs collect independent observations on the original revision for #95. Reassess their raw samples with the candidate policy when available. Formatting a historical report alone preserves the original verdict.
