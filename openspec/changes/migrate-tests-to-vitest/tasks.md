## 1. Runner and coverage

- [x] 1.1 Record the comparison in #38 and reproduce the original Node suites for a coverage check.
- [x] 1.2 Pin Vitest, migrate project suites and consolidate TypeScript helpers. Verify focused cases and typechecking.
- [x] 1.3 Separate historical comparisons and verify manual and current CLI cases independently.

## 2. Commands and verification

- [x] 2.1 Implement independent selection, shared preparation and automatic discovery. Check new-file discovery and the headless run.
- [x] 2.2 Route mandatory probes through test infrastructure and verify packaging, consistency and real editor behavior in the functional run.
- [x] 2.3 Update contributor and agent guidance and verify build, typecheck, lint, formatting and strict OpenSpec validation.

## 3. Product-owned E2E and native checks

- [x] 3.1 Migrate the four remaining project checks to Vitest. Verify public and installed imports in plain Node and exercise the real VSIX and consistency scenarios.
- [x] 3.2 Delegate E2E to product packages, remove the root CLI shortcut and document filtered runs. Verify package selection, headless and aggregate execution.

## 4. Package-owned configuration

- [x] 4.1 Move discovery to local Vitest configurations and leave workspace tests in their own configuration. Compare the file inventory and verify local CLI selection.
- [x] 4.2 Run package scripts serially in dependency order through pnpm. Check independent, headless and full runs, then update guidance and validation evidence.
- [x] 4.3 Retire the smoke suite and root shortcuts. Preserve each test in its owning category and verify the four named workspace commands.

## 5. TypeScript tests and performance programs

- [x] 5.1 Convert all remaining project test files, the declaration project helper and performance programs to strict TypeScript. Preserve cases, assertions and native fixture access.
- [x] 5.2 Compile performance programs outside measured intervals. Check direct launches and ensure paired runs copy the same compiled workload into both builds.
- [x] 5.3 Compare the original and emitted workloads on the same product build, validate result shapes and counters, and check package and workspace selection.

## 6. Vitest in the real Extension Development Host

- [x] 6.1 Migrate the 188 integration cases to Vitest in one real editor process. Compare names with the original inventory, repeat the run and verify filtering and failure propagation.
- [x] 6.2 Discover native E2E scenarios via Vitest. Remove the test build and verify real probes, VSIX, workspace checks and isolation boundaries.
- [x] 6.3 Document selection, desktop-independent checks and safe process sharing. Verify the aggregate workflow and tooling.
- [x] 6.4 Convert the remaining 26 editor test launchers, drivers and helpers to strict TypeScript. Preserve direct source execution, native module identity, VSIX isolation and performance entry points.

## 7. Full-run scheduling and desktop lifetime

- [x] 7.1 Supersede the full-run scheduling in 4.2 with two pnpm queues after shared preparation. Verify package selection, failure propagation, isolation, overlap and the original functional inventory.
- [x] 7.2 Address review findings 1 and 2. Bound desktop launchers, preserve the installed SDK and reload budgets, propagate cancellation, and verify process-tree cleanup before profile removal.
- [x] 7.3 Exercise the final aggregate with both queues and the restored scenarios. Check named selections, packaging, functional results and tooling. Update guidance and verification records.
- [x] 7.4 Address re-review finding 6. Stop orphaned process groups with nested working directories, contain lookup errors and recheck for surviving descendants before releasing a profile.
- [x] 7.5 Exercise cancellation through the Vitest context and its finished hook. Reject an enclosing timeout without enough time for cleanup.
- [x] 7.6 Give standalone reload the same cleanup guarantees as installed verification. Check a surviving descendant, real reload and cancellation with a live server.
