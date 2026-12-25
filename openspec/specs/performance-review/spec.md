# performance-review Specification

## Purpose

Give maintainers comparable evidence about performance changes and require an explicit decision before accepting a measured regression.

## Requirements

### Requirement: Performance coverage by trigger

Each pull request selected for full checks SHALL verify observation integrity and compare representative end-to-end workloads plus the shared affected selection. Nightly scheduling SHALL run the full performance suite, stress cases and sustained memory checks for an unverified default-branch revision. Maintainers MUST be able to request the same full run manually. Automated checks MUST exclude historical legacy comparisons.

#### Scenario: Select a pull request workload

- **WHEN** the trusted scope requires full checks
- **THEN** the selection includes full reference applications, saved changes through both hosts and a large workload even if the affected selection is empty
- **AND** shared changes include downstream hosts, unknown impact widens coverage and overlapping selections run once
- **AND** the report explains each selection and omission

#### Scenario: Account for deliberate omissions

- **WHEN** the current base policy selects documentation or OpenSpec checks alone
- **THEN** scope and Static must succeed and the enforced final decision checks their results for the current revision and attempt
- **AND** both functional queues, measurements, assessment, preflight and review must be skipped without a performance verdict or approval

#### Scenario: Avoid repeating a successful full run

- **WHEN** the most recent full attempt on the default branch succeeded on the current SHA
- **THEN** a nightly trigger skips expensive measurements and reports the matching successful run
- **AND** a previous skip, PR check or same-revision calibration cannot establish that success

#### Scenario: Check new or unsuccessfully verified work overnight

- **WHEN** the SHA changed, no prior attempt can be verified or the latest full attempt failed, was cancelled or was incomplete
- **THEN** the nightly run checks that exact revision with the full performance suite, stress and sustained memory workloads
- **AND** an earlier passing attempt cannot hide a later unsuccessful attempt on the same SHA

#### Scenario: Request a full run manually

- **WHEN** a maintainer requests a full run on the default branch
- **THEN** the same complete checks run even if a previous attempt succeeded on this SHA
- **AND** overlapping full runs are serialized and a manual calibration remains separate

#### Scenario: Check cumulative drift

- **WHEN** a scheduled or manually requested full run executes
- **THEN** it verifies the current suite independently of any historical baseline
- **AND** a comparable previous published revision supplies an additional drift comparison when available
- **AND** an absent or incompatible optional baseline has a visible reason and yields no speed claim

### Requirement: Comparable automated evidence

Each required scenario comparison SHALL use the exact event base and head commits, one driver, SDK, fixture and isolated measuring runner with alternating serial trials. CI SHALL preserve the shared runner's measurements and classifications in a readable summary and downloadable machine-readable evidence.

#### Scenario: Measure independent PR scenarios in parallel

- **WHEN** a pull request requires performance measurements
- **THEN** at most six standard runners cover the complete selection exactly once
- **AND** one runner executes both revisions, all alternating pairs, work observations and any confirmation for a given scenario
- **AND** in reporting mode a PR runs one series of six pairs per scenario and leaves directional signals unconfirmed for human review
- **AND** local comparisons and calibration retain automatic confirmation by default
- **AND** a failing group leaves other groups running and each group retains its available evidence

#### Scenario: Verify a combined decision

- **WHEN** all measurement groups succeed
- **THEN** the base verifier reconstructs the expected groups and binds one comparison ID to all their plans and reports in deterministic order
- **AND** missing, duplicated, stale, unexpected or incompatible evidence prevents success and approval
- **AND** observations from different runners remain separate and any unresolved scenario blocks approval

#### Scenario: Reproduce a comparison

- **WHEN** a reviewer inspects the run
- **THEN** the evidence includes both commit IDs, tool and runner versions, workload identity and size, selection reasons, sample counts, attempts, work counters and a local reproduction command
- **AND** it distinguishes medians, dispersion, paired absolute and relative changes, applicable pooled p95 values and their deltas
- **AND** applicable resource measurements, provider wait and execution are distinct and missing values stay unavailable

#### Scenario: Summarize the comparison on the pull request

- **WHEN** a current comparison has complete evidence
- **THEN** one comment identifies both revisions, scenario and pair counts, and links to the run and its artifacts
- **AND** an emoji-free table counts stable, improved, regressed and inconclusive scenarios by Core, CLI, VS Code and Memory, with a total row
- **AND** one collapsed section explains the category and four verdict columns and lists deviations with absolute base and PR medians, available p95 values for both revisions and signed percentage changes, highlighting deltas crossing the shared noise filters
- **AND** the legend distinguishes the median of paired percentage changes from the change between the two displayed medians and identifies pooled p95 comparisons
- **AND** memory changes show both medians in MiB and paired memory deltas, unavailable values stay unavailable and a comparison without deviations keeps only the legend in the collapsed section
- **AND** single-series signals remain unconfirmed for human review

#### Scenario: Surface a repeated increase below the timing filter

- **WHEN** an otherwise stable operation's paired median rises at least 30% but stays below the minimum time delta, with a slowdown in at least five of the six pairs
- **THEN** the same collapsed section shows both medians with their units, the absolute time difference, relative change and slower pair count separately from ordinary signals
- **AND** this observation cannot change any verdict, trigger confirmation, duplicate a flagged operation or block a PR

#### Scenario: Fail an unsupported comparison

- **WHEN** an endpoint is missing, dependencies are incompatible or a required workload produces incomplete evidence
- **THEN** the report identifies the affected input, any lockfile differences and the reason
- **AND** the required comparison fails without a performance verdict or an approval option

### Requirement: Calibrated merge decision

The final performance check SHALL become required for merge after repeated same-revision calibration and validation of the reporting and approval paths. It MUST evaluate every prerequisite and permit exceptions only for confirmed timing or resource regressions.

#### Scenario: Report comparisons before enforcement

- **WHEN** CI runs in the default reporting mode
- **THEN** a human evaluates paired median and p95 changes between the PR base and head along with resource changes
- **AND** timing and memory classifications including unresolved noise are informational and cannot require approval or trigger a merge decision
- **AND** the minimum absolute and percentage changes filter noise in deltas only, with no fixed latency limits for individual revisions
- **AND** incorrect results, missing or invalid observations and infrastructure failures still fail their jobs
- **AND** performance checks never fail because of the magnitude of an individual revision's time, memory or work counters
- **AND** each paired report shows matching work counts and their signed differences for human review, without inferring significance from a single observation
- **AND** an unavailable base verifier is reported explicitly without a verified verdict

#### Scenario: Establish the decision policy

- **WHEN** a new runner class or comparison policy is introduced
- **THEN** repeated same-revision runs on the standard GitHub-hosted Ubuntu runner demonstrate noise and exercise the report before enforcement
- **AND** failures remain visible while enforcement is pending
- **AND** calibration cannot waive incorrect results, authorize a pull request or replace a full scheduled run

#### Scenario: Resolve stable and noisy measurements

- **WHEN** enforcement is enabled and required checks complete with valid evidence
- **THEN** stable or improved results pass automatically
- **AND** noisy evidence receives at most one independent confirmation from the shared runner
- **AND** persistent uncertainty blocks success with a reason for investigation

#### Scenario: Assess early and request review only when eligible

- **WHEN** measurements finish successfully while other checks are pending
- **THEN** assessment can evaluate the evidence immediately
- **AND** requesting review requires a confirmed regression, successful prerequisites and verified environment protection

#### Scenario: Review a measured trade-off

- **WHEN** enforcement is enabled and a confirmed regression is the only remaining obstacle
- **THEN** a designated maintainer can inspect the changed metrics and approve or reject that exact comparison
- **AND** success requires recorded approval, reviewer identity, a rationale and any supplied follow-up link bound to the pull request, both revisions and the measured run
- **AND** missing, rejected, expired or superseded decisions cannot pass

#### Scenario: Invalidate earlier approval

- **WHEN** the head or base changes or the measurements are rerun
- **THEN** the previous decision cannot authorize the new evidence
- **AND** any new confirmed regression requires a fresh decision

#### Scenario: Preserve non-negotiable failures

- **WHEN** a required prerequisite fails, is cancelled or skipped, or either revision violates correctness or evidence requirements
- **THEN** the final check cannot pass even with an approval or faster measurements
- **AND** an explicitly unnecessary review on a clean comparison does not block success

### Requirement: Reviewable p95 support

The performance review SHALL retain significant pooled p95 deviations for human review and derive confirmation from verified paired observations using the shared timing policy.

#### Scenario: Inspect a large pooled change

- **WHEN** a pooled p95 crosses both noise filters
- **THEN** the comparison shows both pooled values, the signed change and either pair support or insufficient session size
- **AND** the PR comment keeps this evidence in the collapsed deviations section
- **AND** a single PR series cannot establish a directional verdict

#### Scenario: Verify a reported regression

- **WHEN** an artifact claims a confirmed tail regression without sufficient pair evidence
- **THEN** the verifier rejects the inconsistent verdict after replaying the samples
- **AND** uncertainty on one operation remains unresolved even if another operation shows a confirmed regression
