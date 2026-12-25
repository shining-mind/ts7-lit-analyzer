# Design

## Context

The [proposal](proposal.md) covers the verification portion of [#95](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/95). The merged work from #38 defines [two functional queues](../../../tests/README.md), a [reference workspace](../../../tests/fixtures/reference/README.md) and a [shared performance runner](../../../docs/performance.md). Its OpenSpec changes still await archival. Use the merged commands even where older specifications still describe smoke tests. The repository has no required CI checks today.

## Goals / Non-Goals

- Keep package-owned test selection and one performance policy for contributors, agents and CI. A contributor must be able to replay a check from its evidence.
- Use only [standard GitHub-hosted runners for public repositories](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories). Exclude self-hosted machines, larger runners, custom images and paid storage increases. Keep cache limits at the included allowance and expire small test reports after seven days.
- Keep analyzer behavior, measurement integrity checks, local default selections and manual legacy studies intact. Limit VSIX handling to the existing installation test. Exclude all release workflows, version changes and credentials.
- Defer a periodic `windows-2025` compatibility check to a follow-up. It should report CLI and real VS Code results independently and distinguish missing Windows tooling or process cleanup from product failures. It does not gate this change.

## Decisions

### Publish one compact comparison per pull request

Listen for completion of the PR workflow with [workflow_run](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run). This requires installation on the default branch. The first PR can use the same renderer manually. Scheduled and manual runs never post. A failed functional suite can still have a complete comparison.

Identify the open PR from GitHub run metadata, including a unique repository, branch and SHA match when fork associations are absent. On a read-only runner use the trusted default-branch checkout, no cache and the existing group verifier. Fetch comparison commits as Git objects only. Treat downloaded reports as untrusted data. Render counts once per selected scenario and only numeric deviations and safe identifiers in a single details block. Include a separate informational table for large relative changes below the time filter. Count each pair once by comparing its session medians. Keep full reports in Actions.

Serialize writes per PR. A separate runner rechecks the endpoints before writing. Give it only the repository read access needed for the pinned checkout and run metadata, plus pull request write access. Locate the bot's own comment by author and marker across pages. Reject ambiguous matches and older runs or attempts. Never copy PR Markdown or publish a decision from the comment. The writer has no role in merge protection.

### Run untrusted code in read-only jobs

Subscribe to `pull_request` only for `opened`, `reopened` and `synchronize`. Cancel superseded work per PR. Use no workflow path exclusions. GitHub [evaluates only the latest check suite for each workflow](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#check-runs-created-with-github_token-stay-expected). Even a skipped caller on `edited` can hide results on the same commit. GitHub uses that event for both text edits and base branch changes. After changing the base branch, reopen the PR or push a new commit before merging so the scope and comparisons use the new base.

Check out the event head by immutable SHA from the base repository's PR ref, verify both event commits and record the actual checkout. GitHub's default PR checkout uses a merge commit. A conflicting PR must first resolve its conflict and a fork may need permission to start. Neither condition grants a pass. [GitHub pull request events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)

Use fresh hosted runners with `contents: read`, credential persistence disabled and actions pinned to full commit IDs. Give only the decision jobs the additional read permissions needed for run history and PR metadata. Never use `pull_request_target` to execute candidate code. Pass untrusted values as data, validate object IDs and names, and escape summaries. Protect changes to workflows, the verifier and benchmark policy through required maintainer review. [GitHub secure use guidance](https://docs.github.com/en/actions/reference/security/secure-use)

Check pinned actions weekly with Dependabot in the workflow root and both composite action directories. Review updates before merging.

### Classify the exact revisions before scheduling jobs

Run the base revision's classifier in isolation. Compare the complete trees of the event base and head with a NUL-delimited Git diff and rename detection disabled. Both the deletion and addition must qualify. A branch behind its target can therefore receive extra checks. Missing policy on the first PR or an empty diff selects full checks. A failed checkout or classification blocks the decision.

| Paths in the diff                                                                          | Static                                    | Workspace, Editor and measurements |
| ------------------------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------- |
| Recognized documentation Markdown only                                                     | Formatting                                | Skip                               |
| OpenSpec Markdown or change metadata (`.openspec.yaml`), optionally with documentation     | Formatting and strict OpenSpec validation | Skip                               |
| Anything else, including fixtures, tools, CI, executable files, symlinks and unknown paths | All static checks                         | Run                                |

Allow only regular, non-executable files. Recognize project guides at the root, package guides, `tests/README.md`, `docs/` and `.agents/docs/`. Treat OpenSpec configuration and executable research files as full changes. Publish the chosen scope and reason. During enforcement, keep the final decision for every checked revision.

### Keep failures independent

Pin Node 26.12.1 and pnpm 12.14.0 initially. Install with `pnpm install --frozen-lockfile`. Use `pnpm fixtures:setup` for the nested frozen install and reference build. Cache only the pnpm store, keyed by trust scope, OS, architecture, tool versions and both lockfile hashes. Keep prepared outputs local to a compatible job. Cross-platform artifact reuse risks mixing native dependencies and mutable state.

| Job         | Standard runner | Work                                                                                                                         |
| ----------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Static      | `ubuntu-24.04`  | `pnpm build` before `pnpm typecheck`, plus `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate --all --strict` |
| Workspace   | `ubuntu-24.04`  | Build, prepare fixtures, then `LIT_TEST_PREPARED=1 pnpm run _test:workspace`                                                 |
| Editor      | `ubuntu-24.04`  | Verify prerequisites, build, prepare fixtures, then `LIT_TEST_PREPARED=1 xvfb-run -a pnpm run _test:editor`                  |
| Performance | `ubuntu-24.04`  | Use up to six isolated VMs for independent groups. Keep each scenario serial on one VM.                                      |

The table describes full checks. The two queues already compose `pnpm test`. Splitting them keeps CLI and offline packaging results available during a desktop outage. Compare their combined coverage with the local command. Keep editor runs serial with disposable profiles.

### Verify the Linux editor on the standard runner

Follow the [VS Code CI guide](https://code.visualstudio.com/api/working-with-extensions/continuous-integration#github-actions) to supply a virtual X display. Check installed packages first. Refresh apt indexes only when installing missing prerequisites. Verify the tools and display on both paths. Provision Xvfb, xauth, Electron libraries, `unzip`, `ps` and `lsof`. Download the pinned [Native Preview archive](../../../packages/vscode-extension/README.md#native-preview-archive) for `linux-x64` once per job and set `NATIVE_PREVIEW_VSIX` to an absolute path. The shared helper must select the SHA-256 digest by the actual Node platform and architecture before installation. Never substitute another target or accept a digest supplied by the workflow.

Exercise the actual VS Code 1.140.0 Extension Development Host, Native Preview 1.0.2, the installed VSIX and the workspace TypeScript 7.1.0-beta SDK. Verify activation, a provider response and cleanup on GitHub Actions before rollout. A local Linux container or a successful macOS run cannot establish hosted readiness. Keep the same helper usable with a local Linux display or macOS desktop.

Collect separate JUnit files for each Vitest invocation, including the embedded host, with opt-in CI reporting. Keep local output unchanged. Always summarize completed, failed, missing and intentionally skipped coverage. Include the [manual focus-dependent check](../../../tests/README.md#real-vs-code-runs). Verify the expected suites collected tests. A package that declares no suite for a category creates no obligation to run one.

### Partition PR scenarios and compare each pair serially

For full PR checks, use a small typed adapter to combine the mandatory set with the existing selector. The [selector](../../../tests/performance/runner/selection.ts) accepts either explicit names or affected paths. Preserve its semantics and retain both selection reasons.

1. Resolve the event SHAs, including for forks. Preview `pnpm perf:compare --base <base> --head <head> --affected --list --format json`.
2. Take the union with `cli-reference`, `cli-catalog`, `editor-catalog`, `cli-batch` and `editor-typing` in registry order. The first three cover checked-in applications and saved changes. The batch control adds a generated 500-component graph. Typing records warm editor work for comparison.
3. Use a matrix only for PR measurements. Partition the selection deterministically into at most six nonempty groups using the observed relative cost per attempt. Assign the largest remaining scenario to the lightest group and keep registry order within each group. Assign new scenarios by default so an unfamiliar name cannot fall out of coverage. Keep the timings outside version control.
4. Run `pnpm perf:compare --base <base> --head <head> --format json <names...>` once per group. Freeze the current driver, SDK and prepared fixture for both isolated builds. Compare lockfiles and let the existing dependency checks decide compatibility. Alternate six pairs per scenario. In reporting mode use `--single-series` to skip automatic confirmation and mark unconfirmed changes inconclusive. Keep the six-minute turnaround goal separate from measurement checks. Run the same command without that flag for confirmation. Enforcement and calibration retain automatic confirmation. Keep counters outside timing samples.

Each group gets an isolated standard runner and a distinct artifact for this run and attempt. A failed group must leave other groups running. Assess all groups together using the base policy. Recompute the expected partition, check each plan and report, and require matching revisions, workload identity and toolchain across groups. Keep per-runner metadata and compare samples only within their own scenario. Bind the combined decision to all plans and reports in a stable order.

Compare the longest parallel job with the original serial job and report total runner time separately. Parallel jobs repeat setup and builds. They do not change the nightly, manual or calibration schedules or the local comparison command.

### Avoid redundant full runs

Each night, resolve the default branch SHA and inspect the most recent full performance attempt on that branch. Skip expensive jobs only when that attempt succeeded on this SHA. Report the reason and link the successful run. A skipped schedule, PR comparison or calibration is never evidence of a successful full attempt. Run on a new SHA, first use, unavailable evidence or after a failed, cancelled or incomplete attempt. A later failure supersedes an earlier success for the same SHA. Serialize full runs and recheck after waiting for a running attempt.

Allow a manual full run on the default branch even when that SHA already succeeded. Use the same `xvfb-run -a pnpm test:perf --all --format json` for both triggers. Include fixed-size stress controls and sustained memory checks. Use shallow checkouts for both modes. Keep calibration separate and fetch only the optional release tag for drift when needed. After the full run, compare against the previous published revision if available and compatible. Record its commit or the reason for omission. The optional drift comparison cannot replace the current suite. Keep `legacy-cli-compare` out of every workflow.

### Extend evidence where the measurements originate

Capture real provider wait and execution from matching instrumented requests with successful, current results. Preserve end-to-end timings separately. The [controlled hold](../../../tests/editor/editor-driver.ts) exercises a race and would distort latency.

The [runner](../../../tests/performance/runner/execute.ts) currently returns an inconclusive timing result for observation-only workloads. Add a separate resource decision for `memory` and a bounded `memory-sustained` scenario. Reuse an analysis session for a fixed number of edit, delete and recovery cycles after warm-up. Check diagnostics, quiescence and child disposal. Compare repeated like-for-like settled heap and RSS observations by process, separately from sampled peaks. Distinguish shared host, driver and native child memory. Calibrate absolute byte floors, relative thresholds and dispersion in the shared classifier using repeated same-commit trials. Retain descriptive metrics when their scope cannot support a comparison.

Version the report extension and preserve replay of existing JSON. Keep raw samples in Actions artifacts. Render the job summary from the same data with `pnpm perf:report <file> --format markdown`. Attach selection, environment, attempt identity and exact local commands. Retain partial evidence on failure. The [exit status](../../../tests/performance/reporting/report.ts) alone cannot distinguish regressions from stable measurements.

### Report changes before enforcement

Use the same policy for local and hosted runs across all performance scenarios. Check correct results, attribution, sample coverage and the validity of observations. Never set per-revision performance limits on latency, memory, calls, repeated work, transfers or reuse. Single runs report observations. Compare paired changes in milliseconds and percent, using the existing delta floors and confirmation rules to filter noise. Show matching work counters with base, head and signed delta. A single instrumented observation on each revision is descriptive. Maintainers judge the changes.

By default, maintainers interpret the reports. Do not request protected approval or issue an automated merge decision. When the base lacks a verifier, identify the unverified comparison and retain measurements for human inspection. Otherwise verify evidence even in reporting mode. Invalid evidence fails verification. Inconclusive valid evidence remains visible without failing the reporting job. Set the repository variable `PERFORMANCE_REVIEW` to `required` to enable enforcement only after calibration and approval of the repository settings.

### Bind decisions to the evidence

When the verifier is available or enforcement is enabled, start isolated assessment as soon as all measurement groups succeed, independently of Static, Workspace and Editor. Use a verifier from the trusted base revision. Only a confirmed regression with successful scope, static, functional, measurement and assessment jobs can reach the protection preflight and then the review environment. It reads bounded, schema-checked data from this run only. It never imports candidate code or executes artifacts. Verify expected coverage, both SHAs, attempt and artifact identity before requesting review. A new report format must have a compatible reader on the base branch before a candidate can rely on it.

The following outcomes apply after enforcement is enabled.

| Evidence                                                                                                                   | Outcome                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Verified documentation or OpenSpec scope, Static passed, all functional, performance and review jobs skipped               | Report intentional skips without a performance verdict. |
| Failed, missing, cancelled or skipped required prerequisite, invalid inputs, invalid observation or persistent uncertainty | Fail with the reason. No approval path.                 |
| All required metrics stable or improved                                                                                    | Pass without review.                                    |
| Confirmed timing or resource regression with all other requirements met                                                    | Require a documented decision on the affected metrics.  |

Preconfigure a secret-free `performance-review` environment with designated maintainers and bypass disabled. Use `deployment: false` for the review job. [GitHub environments without deployments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments#using-environments-without-deployments)

Display a comparison ID derived from the PR, both SHAs, run ID, attempt and report digest. Require that ID and a rationale in the review comment, with an optional follow-up URL. GitHub allows an empty comment, so verify the environment, approval, reviewer and comment through [run review history](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run). Preserve the decision in the summary. Reject stale, ambiguous or unavailable evidence. [GitHub review procedure](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments)

Make `Performance decision` directly depend on every prerequisite and the conditional review. Evaluate all results with `always()`, recheck current PR endpoints and validate the exact jobs for the current scope and attempt. Require preflight and review to be skipped for clean or reduced runs. Reject unknown scope, unexpected evidence or an incomplete rerun. Require a full rerun for new measurements. A partial rerun cannot reuse approval from a different attempt.

## Risks / Trade-offs

- **Hosted desktop or fork limitations** → Prove real activation, installed VSIX checks and review history access on hosted runs, including a fork. Keep the affected checks visibly blocked if provisioning or approval fails.
- **Variable work counts** → A snapshot may finish before the next keystroke or be cancelled during deletion. Keep checkpoints and per-key observations. Compare work on both revisions without a fixed count. Keep independent functional coverage for cancellation and current results.
- **Runner noise and cost** → Measure duration and false positives on repeated identical revisions. Preserve all required coverage and bound retries in the shared tool.

## Migration Plan

1. Validate local reports and decision fixtures. Introduce the verifier and reporting workflow before enforcement. On the first PR the base lacks the verifier. Report that prerequisite as missing and never substitute the candidate's verifier for an approval.
2. With the verifier on the base branch, exercise the fork path. Run separate manual calibration with identical explicit endpoints on the standard Ubuntu runner. Repeat when the runner class, toolchain or comparison policy changes. Test approval outcomes with isolated example reports. Calibration and examples cannot satisfy a PR check.
3. With repository authorization, require verified functional checks independently. Require the final decision only after validating the protected review path and a clean real comparison. Require branches to be [up to date](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) so a changed base requires fresh evidence.
4. If rollout fails, restore the previous required-check configuration before removing a required job. Keep reporting available for diagnosis and repair the failing prerequisite before reenabling enforcement.
