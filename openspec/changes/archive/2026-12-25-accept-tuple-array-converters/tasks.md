# Tasks

## 1. Reproduce the mismatch

- [x] 1.1 Compare the two TS7 predicates within a snapshot and run the reported panel through the current and pinned legacy CLIs.
- [x] 1.2 Add eager and lazy rule regressions for tuple forms, alternatives, genuine mismatches, other modes and uncertainty. Compare direct bindings with equivalent TS7 writes.
- [x] 1.3 Add the panel to the shared playground, check CLI default, strict and disabled results and real editor ranges, and reproduce the false positives before changing runtime code.

## 2. Accept tuple values

- [x] 2.1 Update analyzer-core's built-in Array check and confirm the focused tests, including the independent invalid bindings and retained numeric finding.

## 3. Verify and record results

- [x] 3.1 Record the scoped comparison for #11 and update the playground notes.
- [x] 3.2 Run build, typecheck, lint, formatting, full tests including the real editor, strict OpenSpec validation and paired affected performance checks against the pre-issue revision.
- [x] 3.3 Review the implementation independently, resolve confirmed findings and verify the resulting diff against the scenarios.
