# Tasks

## Review follow-ups at 127a8e2

- **1.5** The new JUnit action now counts Vitest unhandled errors separately and flags unexpected projects without discarding ordinary results. The hosted regression cases cover both mixed reports. Execution is pending.
- **1.4** The new platform selection tests now assert each of the four Native Preview 1.0.2 digests independently. Keep real archive checks in the platform rollout. Execution of the revised assertions is pending.

## Implementation awaiting verification

- **1 and 3** The PR queues, measurement plan, artifact collection, nightly history check and manual calibration are implemented. Verify the workflows on hosted runners, including a fork, lockfile changes and deliberately incomplete reports.
- **2** Schema 2 adds provider event attribution, paired memory comparisons and the sustained workload. Check the original workloads against the baseline. Use the per-key snapshot counts in `work.deletionKeys` to investigate the intermittent second update. The cause remains open and the budget is unchanged.
- **4** The base verifier, conditional review and final decision are implemented. Exercise the decision fixtures and verify review history with individually designated maintainers. The first PR against a base without the verifier must report the missing prerequisite.
- **5** Type checking, lint, formatting and workflow syntax checks passed after the review fixes. Functional runs, memory and provider measurements, calibration and protection settings still require validation. Keep required checks disabled pending rollout approval.

## 1. Reproduce the functional checks

- [ ] 1.1 Add a read-only pull request workflow with pinned actions, head checkout, isolated standard `ubuntu-24.04` jobs and cancellation per PR. Verify every runner is free for public repositories and that no paid storage expansion or private machine is required. Test opening, reopening, synchronization and base changes without path filters or privileged triggers.
- [ ] 1.1a Verify title and body edits preserve existing failures and active checks. Check weekly Dependabot coverage for workflow and composite action pins.
- [ ] 1.1b Verify trusted scope and Static commands for documentation, OpenSpec, mixed changes, metadata, scripts inside documentation, renamed paths, fixtures, symlinks, unknown paths and missing base policy.
- [ ] 1.2 Pin Node and pnpm, enforce both frozen installs and scope the store cache to compatible inputs. Verify cold and warm runs, a changed lockfile and rejection of an outdated lockfile.
- [ ] 1.3 Run the static checks and prepared workspace queue from [the design](design.md). Compare suite discovery with the local scripts and verify that a failing CLI assertion leaves actionable results including offline package coverage.
- [x] 1.4 Select the pinned Native Preview SHA-256 by host OS and architecture in the shared test helper. Cover Linux and macOS x64 and arm64, missing and corrupt inputs, cross-platform mismatches and unsupported targets. Document local display and Xvfb setup.
- [x] 1.4a Exercise the real Linux editor locally under Xvfb. Check SDK activation, installed VSIX behavior, cleanup and CLI/editor agreement. Recheck macOS startup and desktop-independent unit tests.
- [ ] 1.4b Provision the pinned Linux x64 archive, display and tools in the hosted editor and performance jobs. Test preinstalled and missing packages, including the apt fast path. Verify the prepared editor queue on GitHub Actions and confirm independent jobs still run on a desktop prerequisite failure.
- [ ] 1.5 Collect per-invocation JUnit files including embedded Vitest. Test a failed suite, missing or empty required output and deliberate skips. Document local reproduction and the manual focus case in the test guide and check the commands.

## 2. Complete shared benchmark evidence

- [ ] 2.1 Capture the existing workload inventory and baseline reports outside version control. Verify default and affected selections, the observation-only memory result and the zero-resolution contract restored in [#121](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/121). Investigate the independent `deletion` work-count variation on identical revisions.
- [ ] 2.2 Record matching provider wait and execution observations in the real editor. Test correct attribution, cancelled and stale requests, missing data and exclusion of artificial holds from measurements.
- [ ] 2.3 Add the bounded `memory-sustained` workload to the shared registry. Run it locally and verify repeated diagnostics, stable checkpoints, independent sessions, native child disposal and failures on stale work or leaked processes.
- [ ] 2.4 Add repeated paired resource observations and an independent resource classification to the shared tool. Test stable, improved, confirmed, noisy, incompatible and missing samples, including a resource regression with faster timings and a memory-only comparison.
- [ ] 2.5 Version the evidence and update JSON, Markdown and terminal replay. Verify old and new report fixtures, unavailable fields, failed checks and the documented local commands in `docs/performance.md`. Compare unchanged workloads against the baseline without changing work budgets.

## 3. Schedule and report comparisons

- [ ] 3.1 Combine the five required scenarios with the shared affected preview in registry order. Test deduplication and selection reasons on full checks with mixed documentation, CLI, editor, shared code and unknown paths. Verify the manual historical suite stays excluded even when present.
- [ ] 3.2 Fetch and verify exact base and head commits in the performance job. Run one serial comparison with the shared driver. Test a fork, a distinct merge commit, unavailable objects, compatible lockfile edits and incompatible dependencies.
- [ ] 3.3 Share the full performance, stress and sustained memory run between nightly scheduling and manual dispatch. Test first use, changed SHA, unchanged successful SHA, a failed or cancelled attempt after success, missing history, concurrent triggers and forced manual runs. Verify skip evidence and ensure calibration, PR checks and skipped schedules never qualify as full attempts.
- [ ] 3.3a Verify full coverage with no historical project and test comparable, missing and incompatible optional drift baselines independently. Verify shallow calibration and targeted tag fetches.
- [ ] 3.4 Render the summary from the shared report and retain JSON plus run metadata even on failure. Replay the documented command and verify both SHAs, environment, fixture, counts, medians, paired deltas, dispersion, p95, work, provider and resource data against the artifact.
- [ ] 3.5 Add a manual calibration run on the default branch for repeated identical revisions. Document the schedule, reproduction and interpretation in the performance guide. Verify one bounded confirmation, visible uncertainty and isolation from PR results. Keep timings out of version control.

## 4. Require a decision for confirmed regressions

- [ ] 4.1 Start trusted assessment after measurements while functional jobs are still running. Test an absent base verifier, unsupported report version, malformed, incomplete, duplicate, stale and mismatched evidence, including a zero exit status with a regression or inconclusive result. Verify no candidate code or executable artifact runs in this job.
- [ ] 4.2 Implement conditional `performance-review` and read-only review verification. Verify no preflight or approval request while a prerequisite is pending or failed. Test approval with rationale and optional link, rejection, empty rationale, missing protection, wrong environment, inaccessible history and stale comparison IDs.
- [ ] 4.3 Evaluate all direct prerequisites in `Performance decision`. Test both reduced scopes, missing scope, unexpected evidence, invalid skips, clean and improved results, skipped optional review, failed, cancelled and missing required jobs, uncertainty, expired approval, changed base or head and full or partial reruns. Verify a work violation on either side cannot be approved.
- [ ] 4.4 Document the decision table, reviewer procedure, required checks, workflow protection, reruns and rollback in contributor guidance. Walk through the examples against decision fixtures and verify approval requires no secrets or deployment.

## 5. Verify hosted behavior and roll out

- [ ] 5.1 Run the applicable local build, type, lint, formatting, strict OpenSpec and functional checks. Compare the union of hosted suites against `pnpm test` and record evidence of installed VSIX and cross-host coverage.
- [ ] 5.2 With repository authorization, exercise documentation-only, OpenSpec-only and full PRs, a passing PR, fork, intentional functional failure and missing editor prerequisite. Verify permissions, cancellation, failure visibility and independent results on GitHub Actions.
- [ ] 5.3 Run repeated same-revision comparisons on standard GitHub-hosted Ubuntu x64 with Xvfb. Inspect variability, duration, confirmed regressions and persistent noise. Verify the shared policy against the calibration data before enforcing thresholds.
- [ ] 5.4 With the protected environment configured, verify a confirmed regression with approval and rejection, then a push after approval. Check that fork reviews work and only the recorded decision for the current attempt can pass.
- [ ] 5.5 With repository authorization, enable verified functional checks and require the final performance decision once both revisions satisfy the original work contracts, including the module resolution and deletion checks. Confirm branch protection blocks stale or failing checks and accepts a verified clean result.
