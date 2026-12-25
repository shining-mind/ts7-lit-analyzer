# Tasks

## 1. Reproduce the false positive

- [x] 1.1 Compare the current CLI and pinned legacy CLI on the same saved listener example and verify the TS7 identity evidence.
- [x] 1.2 Cover signatures, global and aliased types, shadowing, nullable and mixed unions, callable and invalid members, genuinely unavailable evidence and rule disablement in eager and lazy analysis.
- [x] 1.3 Add the shared playground example, assert both CLI profiles, disabled output and exact ranges, and exercise an unsaved change and repair in VS Code. Confirm the pre-fix failure before editing runtime code.

## 2. Recognize callable evidence

- [x] 2.1 Update the shared listener check with lazy same-snapshot global identity for listeners and methods. Preserve all unrelated compatibility decisions.
- [x] 2.2 Verify focused regressions including the real Extension Development Host and document the scoped parity evidence for #11.

## 3. Complete verification

- [x] 3.1 Run build, typecheck, lint, formatting, full tests, strict OpenSpec validation and paired affected performance checks against the pre-issue revision.
- [x] 3.2 Review the implementation independently, resolve confirmed findings and check the final behavior against the scenarios.
