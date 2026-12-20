## 1. Delivery

- [x] 1.1 Check input identity and conservative lexical exclusion on representative declarations, including uncertain and escaped syntax.
- [x] 1.2 Integrate the optimization into owned lazy builds, preserving graph membership, metadata and overlay semantics. Compare checker and registration behavior to ordinary traversal.
- [x] 1.3 Verify CLI, references, stale work and the Extension Host, run paired and end-to-end performance controls and resolve review findings.
- [x] 1.4 Compare repeated ts7OneImport to the baseline and ts7Empty control with `pnpm perf cli-compare cli-scope cli memory`, `pnpm perf template large large-edit large-member`, `pnpm perf editor editor-discovery` and the paired driver. Separate both directions of estimated traffic and TS7 timing from process memory. Measure the heavy import's RSS separately.
