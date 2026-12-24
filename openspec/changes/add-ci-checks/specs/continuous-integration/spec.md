# Spec Delta

## Purpose

Give contributors reproducible feedback on pull requests while keeping untrusted code isolated and making gaps in test coverage visible.

## ADDED Requirements

### Requirement: Standard public repository runners

All automated checks SHALL run on standard GitHub-hosted runners available free to the public repository. Checks MUST NOT require a self-hosted runner, a paid runner class, a custom image or additional paid storage.

#### Scenario: Provision a clean editor job

- **WHEN** a pull request starts on the standard Ubuntu x64 image
- **THEN** the editor job provisions Xvfb and the platform-matched Native Preview archive and verifies real VS Code activation with the pinned SDK
- **AND** the performance job uses a separate standard Ubuntu runner with the same prerequisites
- **AND** neither job requires a physical desktop, a private machine or a paid fallback

#### Scenario: Report a failed prerequisite

- **WHEN** the display, verified platform-specific archive, matching SDK or required Linux tools are unavailable
- **THEN** the affected job identifies the failed prerequisite and its remediation and fails without switching to a paid runner or substituting a mock editor
- **AND** independent static and workspace checks still report their own outcomes

### Requirement: Read-only pull request checks

Every new, reopened or updated pull request SHALL receive checks for its current revision, including submissions from forks. Jobs executing candidate code MUST use isolated runners with read-only repository access, no secrets and no publishing permissions.

#### Scenario: Check an external contribution

- **WHEN** a fork submits a pull request and any required permission to start its run is granted
- **THEN** the candidate receives the same required checks as a branch in the repository
- **AND** code from the fork cannot access privileged credentials or supply executable steps to the approval job

#### Scenario: Replace a revision

- **WHEN** a contributor pushes another commit
- **THEN** the new revision receives fresh results even for documentation-only changes
- **AND** a cancelled or superseded run cannot satisfy the new checks

### Requirement: Reproducible functional coverage

CI SHALL use pinned tools, frozen workspace and reference dependencies, and freshly prepared products. It SHALL run the repository's static checks and project-owned functional suites with isolated mutable inputs.

#### Scenario: Verify a clean checkout

- **WHEN** the runner starts with an empty cache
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
