# Tasks

## 1. Reproduce the registration gap

- [x] 1.1 Reproduce #107 before runtime edits with failing rule and reference expectations. Compare the issue fixture with direct TS7 assignments.
- [x] 1.2 Cover source and declaration files, both discovery modes, fixed subclasses, inherited fields, asymmetric accessors and unavailable writes.

## 2. Use the checker instance

- [x] 2.1 Preserve local registration ownership and generic class evidence. Cover global map identity, conflicts, edits and unaffected member references.
- [x] 2.2 Resolve the verified instance per tag and use its writable field. Check independent public setter parameters and preserve incomplete writes for open parameters, receiver-dependent setters and restricted access. Preserve exact optionality and declaration-based attribute lookup. Verify the embedded export boundary.
- [x] 2.3 Cover explicit and default arguments, wrong owners, missing evidence, actual checker errors and a reduced type that TS7 can still check. Keep registration diagnostics separate.

## 3. Verify and review

- [x] 3.1 Update reference documentation and CLI and editor expectations for a default change and revert. Preserve independent errors and source ranges.
- [x] 3.2 Compare the issue sample with direct TS7 assignments. Record any deferred host, suite and performance checks.
- [x] 3.3 Compare the final diff with the affected requirements. Address the reported implementation findings on setter availability, obsolete exports and unaffected records. Further independent review was waived before a verdict.
- [x] 3.4 Compare reduced and exposed error types for both fields and auto-accessors. Verify that redirecting an unrelated package preserves local member references.
