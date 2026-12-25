# Tasks

Implementation checkboxes track delivered code, tests and documentation. Verification checkboxes track observed results. A checked implementation alone does not establish that the workflow passed on GitHub Actions. Keep enforcement disabled until rollout is approved.

## Specification sync

- [x] Synced on 2026-12-25 with [continuous-integration](../../specs/continuous-integration/spec.md), [package-testing](../../specs/package-testing/spec.md) and [performance-review](../../specs/performance-review/spec.md). All 15 affected requirements matched after synchronization.

Keep this change active for post-merge verification, including task 3.18. Recheck the deltas against the main specifications before archiving.

## 1. Pull request checks

### Implementation

- [x] 1.1 Define read-only jobs in [checks.yml](../../../.github/workflows/checks.yml) with pinned actions, immutable checkouts, isolated standard Ubuntu runners and cancellation per PR. Limit the PR trigger to `opened`, `reopened` and `synchronize` so edits cannot create a newer check suite.
- [x] 1.2 Add weekly [Dependabot updates](../../../.github/dependabot.yml) for workflow and composite action pins.
- [x] 1.3 Classify both sides of changes with the [base policy](../../../tests/ci/scope.ts). Add scope fixtures and document Static commands and deliberate skips in the [test guide](../../../tests/README.md#pull-request-checks).
- [x] 1.4 Select the pinned Native Preview SHA-256 by host OS and architecture. Add exact digest assertions for all four targets, missing and corrupt files, target mismatches and unsupported hosts. Document local display and Xvfb setup.
- [x] 1.5 Pin Node and pnpm, use both frozen installs and key the store cache by compatible inputs. Configure separate Static, Workspace and Editor jobs with explicit build and fixture preparation.
- [x] 1.6 Provision the Linux x64 archive, display and tools in the [shared action](../../../.github/actions/prepare/action.yml). Install only missing packages and verify prerequisites in editor and performance jobs.
- [x] 1.7 Collect per-invocation JUnit reports including embedded Vitest. Add [regression cases](../../../tests/ci/results.test.ts) for missing coverage, unhandled errors and unexpected projects from review at 127a8e2. Document reproduction and the manual focus case.

### Verification

- [x] 1.8 Exercise the real Linux editor locally under Xvfb. Check SDK activation, installed VSIX behavior, cleanup and CLI/editor agreement. Recheck macOS startup and desktop-independent unit tests.
- [x] 1.9 Inspect the parsed workflow graph, pinned actions, standard Ubuntu runner selection, checkout boundaries, Static commands and Dependabot directory coverage. Check shell and Python syntax.
- [ ] 1.10 Exercise opening, reopening and synchronization. Check that editing the title or description creates no new run and preserves active, successful and failed checks. After changing the target branch, verify the new base on reopen or push. Confirm free standard runners, included storage and weekly update coverage.
- [x] 1.11 Run scope fixtures for documentation, OpenSpec, mixed changes, metadata, scripts inside documentation, renamed paths, fixtures, symlinks and unknown paths. Verify the first PR without a base policy runs full checks.
- [ ] 1.12 Verify cold and warm caches, a changed lockfile and rejection of an outdated lockfile. Compare hosted suite discovery with local scripts and verify a failing CLI assertion leaves actionable results including offline package coverage.
- [ ] 1.13 Run the revised four-digest assertions and check real archive selection on supported hosts. Verify hosted Linux startup with preinstalled and missing packages and independent jobs on desktop prerequisite failure.
- [ ] 1.14 Exercise the JUnit action with a failed suite, missing or empty output, deliberate skips, unhandled errors and unexpected projects alongside passing tests. Check the documented reproduction commands.

## 2. Shared benchmark evidence

### Implementation

- [x] 2.1 Add per-keystroke snapshot counters to `work.deletionKeys` in the typing workload. Preserve the observations for both revisions.
- [x] 2.2 Record matching provider wait and execution observations separately from end-to-end samples. Add [attribution fixtures](../../../tests/performance/editor-provider.unit.test.ts) for successful, cancelled, stale, ambiguous, missing and held requests.
- [x] 2.3 Register the bounded `memory-sustained` workload with repeated edits, removal, recovery, settled checkpoints and native child disposal checks.
- [x] 2.4 Add repeated paired resource observations and [resource classification](../../../tests/performance/reporting/resources.ts) independent of latency. Add fixtures for noise, incompatible samples, memory-only comparisons and regressions with faster timings.
- [x] 2.5 Write schema 2 reports, retain schema 1 replay and render the evidence in Markdown and terminal output. Update the [performance guide](../../../docs/performance.md) and report fixtures.

- [x] 2.12 Remove fixed per-revision typing latency limits from all runs. Cover slow valid samples, invalid or missing timings and missing or invalid counters. Keep delta noise filters and document the distinction.

- [x] 2.13 Remove fixed performance expectations for work counts across scenarios. Retain correctness and data validation. Cover high, zero, missing and malformed observations and signed differences in reports.

### Investigation and verification

- [ ] 2.6 Capture the workload inventory and baseline reports outside version control. Verify default and affected selections, the original observation-only memory result and the zero-resolution contract restored in [#121](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/121).
- [ ] 2.7 Investigate the intermittent second local update in `editor-typing` on identical revisions. Use `work.deletionKeys` to identify the cause and compare both revisions without a fixed work count.
- [ ] 2.8 Run the provider fixtures and verify attribution in a real editor, including exclusion of artificial holds.
- [ ] 2.9 Run `memory-sustained` locally. Verify diagnostic transitions, stable checkpoints, independent sessions, native child disposal and rejection of stale work or leaked processes.
- [x] 2.10 Run resource fixtures for stable, improved, confirmed, noisy, incompatible and missing samples. Verify that faster timings cannot mask a resource regression and memory-only results have no timing verdict.
- [ ] 2.11 Replay old and new report fixtures including unavailable fields and failed checks. Check the documented commands and compare unchanged workloads against the baseline without fixed performance limits.

## 3. Scheduling and reports

### Implementation

- [x] 3.1 Combine the five required scenarios with the shared affected preview in registry order for full PR checks. Add [selection tests](../../../tests/ci/selection.unit.test.ts) for coverage, reasons and deduplication.
- [x] 3.2 Fetch and verify exact base and head commits and run alternating serial comparisons with the shared driver. Include the revisions, lockfile changes and reproduction command in the [plan](../../../tests/ci/performance.ts).
- [x] 3.3 Share the full performance, stress and sustained memory run between nightly scheduling and manual dispatch in [performance.yml](../../../.github/workflows/performance.yml). Add history fixtures and serialize full runs.
- [x] 3.4 Use shallow checkouts and fetch only the optional published release tag for drift. Report missing or incompatible baselines separately from the current suite.
- [x] 3.5 Render the summary from the shared report and retain available JSON, plan and Markdown artifacts on failure. Add separate manual calibration on the default branch and document scheduling, reproduction and interpretation.
- [x] 3.12 Split PR measurements into up to six deterministic groups using relative costs per attempt from hosted runs. Preserve complete coverage, serial pairs per scenario and separate evidence. Add partition tests and per-group reproduction instructions.

- [x] 3.14 Limit informational PR runs to one series of six pairs. Verify automatic confirmation remains available locally and for enforcement.
- [x] 3.15 Render a compact category table and one collapsed legend with optional deviations and absolute base and PR values from validated comparisons, including repeated sub-threshold increases. Document the first-run limitation and link to full evidence.
- [x] 3.16 Isolate comment publication from PR checks, verify the current target and update one bot-owned comment.

### Verification

- [ ] 3.6 Run selection fixtures for mixed documentation, CLI, editor, shared code and unknown paths. Confirm historical comparisons stay excluded even with the legacy project installed.
- [ ] 3.7 Verify comparison endpoints for a fork, a distinct merge commit, unavailable objects, compatible lockfile edits and incompatible dependencies.
- [ ] 3.8 Exercise first use, changed SHA, unchanged successful SHA, failed or cancelled attempts after success, missing history, concurrent triggers and forced manual runs. Check skip evidence and ensure calibration, PR checks and skipped schedules never qualify as full attempts.
- [ ] 3.9 Verify full coverage without the historical project. Exercise comparable, missing and incompatible optional drift baselines. Check shallow calibration and targeted tag fetches.
- [ ] 3.10 Replay the documented command and inspect artifacts including partial failures. Verify both SHAs, environment, tool versions, fixture, counts, medians, paired deltas, dispersion, p95, work, provider and resource data.
- [ ] 3.11 Verify one bounded confirmation, visible uncertainty and calibration isolation from PR results. Keep timings out of version control.
- [x] 3.13 Check the six-minute turnaround goal without a performance gate. Compare hosted wall time and total runner time against the serial run. Check coverage, artifact names and continued collection after a group failure.

- [x] 3.17 Exercise stable, uncertain, fast operation, memory and repeated comparisons, incomplete evidence, fork association, stale revisions and repeated comment updates with fixtures and replay hosted artifacts.
- [ ] 3.18 After installation on the default branch, confirm creation and replacement on branch and fork PRs, and no publication for documentation or metadata edits.

## 4. Performance decisions

### Implementation

- [x] 4.1 Start [trusted assessment](../../../tests/ci/assessment.ts) after measurements independently of functional jobs. Replay the plan, observation validation and metric decisions from the base revision. Add invalid evidence fixtures.
- [x] 4.2 Gate `performance-review` on successful prerequisites and verified environment protection. Bind approval to the comparison ID, reviewer, rationale and optional follow-up link. Use read-only verification and no deployment.
- [x] 4.3 Evaluate all direct prerequisites and current PR endpoints in [Performance decision](../../../tests/ci/decision.ts). Add fixtures for reduced scopes, stale attempts, unexpected skips and approval outcomes.
- [x] 4.4 Document the decision table, reviewer procedure, required checks, workflow protection, reruns and rollback in [contributor guidance](../../../CONTRIBUTING.md#performance-review).
- [x] 4.9 Verify all group plans and reports together with the trusted base policy. Bind one decision to the complete set and add fixtures for missing, repeated, stale and incompatible groups.

- [x] 4.11 Default to human interpretation of reported changes. Keep protected review and the final decision disabled before enforcement. Document the activation condition and verify the workflow graph.

### Verification

- [ ] 4.5 Verify that a missing base verifier is visible without a verified verdict on the first PR and blocks a required decision under enforcement. With the verifier available, check early assessment and rejection of unsupported, malformed, incomplete, duplicate, stale and mismatched evidence, including zero exit status with a regression or uncertainty. Confirm candidate code and executable artifacts never run in assessment.
- [ ] 4.6 Verify no preflight or approval request while a prerequisite is pending or failed. Test approval with rationale and optional link, rejection, empty rationale, missing protection, wrong environment, inaccessible history and stale comparison IDs.
- [ ] 4.7 Test clean and improved results, both reduced scopes, missing scope, unexpected evidence, invalid skips, failed or cancelled jobs, uncertainty, expired approval, changed endpoints and full or partial reruns. Verify invalid evidence on either side cannot be approved.
- [ ] 4.8 Walk through the documented examples against decision fixtures. Confirm the review path requires no secrets or deployment.
- [ ] 4.10 Exercise fresh complete and partial reruns with the base verifier available. Confirm that one missing or conflicting group blocks review and that approval covers all groups.

## 5. Integration and rollout

- [x] 5.1 Run type checking, lint, formatting and strict OpenSpec validation after the workflow review fixes.
- [ ] 5.2 Complete build and functional verification. Compare the union of hosted suites against `pnpm test` and record evidence of installed VSIX and cross-host coverage.
- [ ] 5.3 Exercise documentation-only, OpenSpec-only and full PRs, a passing PR, a fork, an intentional functional failure and a missing editor prerequisite. Verify permissions, cancellation, failure visibility and independent results on GitHub Actions.
- [ ] 5.4 Run repeated same-revision comparisons on standard GitHub-hosted Ubuntu x64 with Xvfb. Inspect variability, duration, confirmed regressions and persistent noise. Verify the shared policy against calibration before enforcing thresholds.
- [ ] 5.5 With the protected environment configured, verify a confirmed regression with approval and rejection, then a push after approval. Check fork reviews and current-attempt binding.
- [ ] 5.6 With repository authorization, enable verified functional checks and require the final performance decision only after the agreed review rollout. Confirm branch protection blocks stale or failing checks and accepts a verified clean result.
