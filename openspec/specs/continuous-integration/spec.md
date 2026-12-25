# continuous-integration Specification

## Purpose

Give contributors reproducible feedback on pull requests while keeping untrusted code isolated and making gaps in test coverage visible.

## Requirements

### Requirement: Standard public repository runners

All automated checks SHALL run on standard GitHub-hosted runners available free to the public repository. Checks MUST NOT require a self-hosted runner, a paid runner class, a custom image or additional paid storage.

#### Scenario: Provision a clean editor job

- **WHEN** a pull request requires full checks on the standard Ubuntu x64 image
- **THEN** the editor job provisions Xvfb and the platform-matched Native Preview archive and verifies real VS Code activation with the pinned SDK
- **AND** the PR plan uses up to six separate standard Ubuntu runners according to the selected work, each with the prerequisites for its scenarios
- **AND** no job requires a physical desktop, a private machine or a paid fallback

#### Scenario: Report a failed prerequisite

- **WHEN** the display, verified platform-specific archive, matching SDK or required Linux tools are unavailable
- **THEN** the affected job identifies the failed prerequisite and its remediation and fails without switching to a paid runner or substituting a mock editor
- **AND** independent static and workspace checks still report their own outcomes

### Requirement: Read-only pull request checks

CI SHALL check the current revision when a pull request opens, reopens or receives a new head commit, including submissions from forks. Jobs executing candidate code MUST use isolated runners with read-only repository access, no secrets and no publishing permissions.

#### Scenario: Check an external contribution

- **WHEN** a fork submits a pull request and any required permission to start its run is granted
- **THEN** the candidate receives the same required checks as a branch in the repository
- **AND** code from the fork cannot access privileged credentials or supply executable steps to the approval job

#### Scenario: Replace a revision

- **WHEN** a contributor pushes another commit
- **THEN** the new revision receives fresh results even for documentation-only changes
- **AND** a cancelled or superseded run cannot satisfy the new checks

#### Scenario: Edit pull request metadata

- **WHEN** only the title or description changes
- **THEN** the PR workflow does not start a new run
- **AND** active checks continue running and completed checks retain their success or failure

#### Scenario: Refresh checks after changing the target branch

- **WHEN** a contributor changes the target branch without changing the head commit
- **THEN** the edit alone does not trigger checks and previous results do not verify the new base
- **AND** the contributor must reopen the PR or push a new commit before merging to run normal checks against the new base

### Requirement: Isolated performance comments

A separate default-branch workflow SHALL publish the comparison after PR checks complete. Only the comment writer MAY have pull request write access. It MUST NOT execute candidate code, restore PR caches, or consume artifacts directly.

#### Scenario: Publish for a branch or fork

- **WHEN** a completed PR check run has measurement groups
- **THEN** trusted read-only code identifies exactly one open PR from GitHub metadata, validates the run, attempt, endpoints and complete evidence, and prepares a bounded comment
- **AND** the writer rechecks the target and updates only its own marked comment or creates one if absent

#### Scenario: Ignore unrelated or obsolete checks

- **WHEN** a run has no measurements, is cancelled, has stale or incomplete evidence, or cannot be associated with a unique current PR
- **THEN** it cannot replace a comparison or create a misleading verdict
- **AND** comment publication cannot change a check result or grant approval

### Requirement: Select checks from the complete change

CI SHALL classify both sides of every changed path using trusted base policy and report the scope. Only recognized regular non-executable documentation and specification files MAY reduce coverage.

#### Scenario: Edit documentation alone

- **WHEN** all changes are recognized documentation Markdown
- **THEN** Static checks formatting alone and CI skips both functional queues and performance measurements

#### Scenario: Edit specifications with or without documentation

- **WHEN** the changes contain OpenSpec Markdown or change metadata (`.openspec.yaml`) and otherwise only recognized documentation
- **THEN** Static checks formatting and runs `pnpm exec openspec validate --all --strict`
- **AND** CI skips both functional queues and performance measurements

#### Scenario: Require full coverage

- **WHEN** a diff includes code, tests, fixtures, dependencies, configuration, CI, an unknown path or a rename from such a path
- **THEN** all static, functional and performance checks run
- **AND** empty or unavailable scope evidence cannot authorize a reduced run

### Requirement: Reproducible functional coverage

CI SHALL use pinned tools, frozen workspace and reference dependencies, and freshly prepared products. For full checks it SHALL run the repository's static checks and project-owned functional suites with isolated mutable inputs.

#### Scenario: Verify a clean checkout

- **WHEN** full checks start with an empty cache
- **THEN** the build, strict type checking, lint, formatting and strict OpenSpec validation run
- **AND** unit, integration and end-to-end coverage includes discovery, core, the built CLI, offline package installation, a real Extension Development Host, the installed VSIX and CLI/editor agreement on the same saved project
- **AND** historical comparisons and their dependencies are unnecessary

#### Scenario: Reuse prepared inputs safely

- **WHEN** a second job or run has a different platform, toolchain or lockfile
- **THEN** it cannot consume incompatible prepared inputs
- **AND** a stale lockfile fails setup even with a populated cache
- **AND** one scenario's edits cannot affect another scenario or the checked-in reference

### Requirement: Independent and actionable results

A missing mandatory suite, failed prerequisite, incomplete execution or incorrect result MUST prevent success. CI SHALL expose each affected check, failure, deliberate omission and remaining manual verification with reproduction instructions.

#### Scenario: Diagnose a failed or empty run

- **WHEN** a test fails, a mandatory suite collects no tests or a required job is skipped
- **THEN** the result identifies the affected suite and failed or missing coverage
- **AND** contributors can inspect completed evidence and reproduce the affected checks locally
- **AND** any intentionally manual case is distinguished from automated coverage
