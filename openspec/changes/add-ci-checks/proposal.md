# Proposal

## Why

[Issue #95](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/95) calls for actionable feedback on every pull request. The repository already has local tests and paired benchmarks, but contributors cannot see a common result on GitHub or tell whether a measured slowdown needs a maintainer decision.

## What Changes

- Run read-only checks when a pull request opens, reopens or receives a new revision. Include forks and use only standard GitHub-hosted runners available free to this public repository.
- Classify each revision using the base branch policy. Check formatting for documentation alone and also validate OpenSpec strictly for specification changes. Run all checks for code, fixtures, configuration and unknown paths. Keep review status independent of PR title and description edits.
- For full checks, run the existing functional suites, offline package checks, installed VSIX and CLI/editor agreement on Ubuntu. Exercise the real editor under Xvfb with a platform-verified Native Preview archive. Preserve local macOS runs and report desktop-independent results separately.
- Compare the exact base and head of each pull request requiring full checks using a fixed set of end-to-end workloads plus the shared affected selection. Split independent PR scenarios across up to six standard runners with one series of six alternating pairs during reporting. Keep paired trials together and verify the combined evidence before review. Check nightly for a new main revision or an unsuccessful full run. Run the full performance suite, stress checks and sustained memory checks when due or on manual request.
- Extend the shared tools with separate provider wait and execution measurements and reproducible resource comparisons. Publish check summaries, downloadable evidence and local reproduction commands. Keep one compact performance comment per PR, with category counts and a single expandable table for deviations. Publish from the default branch separately from the read-only checks.
- Assess measurements as soon as they finish. Wait for all other checks before requesting review. Track action pins weekly with Dependabot, reuse installed desktop prerequisites and fetch only the revisions needed for performance runs.
- Measure noise by comparing identical revisions on the standard Ubuntu runner before requiring a final performance decision. Only a confirmed performance trade-off can receive a documented exception for the measured revisions.

This change covers the checks in #95 only. Release preparation, tags, publication and distribution are deferred. The issue stays open for that work. A periodic Windows compatibility check for the CLI and VS Code is a separate follow-up.

## Capabilities

### New Capabilities

- `continuous-integration` defines pull request coverage, isolation, prerequisites and observable failures.
- `performance-review` defines when to measure, which evidence to retain and how to decide whether a pull request can merge.

### Modified Capabilities

- `package-testing` gains platform-specific archive checks for Linux and macOS, interactive latency measurements and sustained resource checks, with portable evidence for local and automated comparisons.

## Impact

The change touches GitHub Actions, the workspace test and benchmark helpers, their tests, and contributor guidance. Verify Extension Host startup on a standard Ubuntu runner before enabling required checks. Keep review protection, the manual historical suite, paired work observations and analyzer behavior. Neither private infrastructure nor paid runner capacity is required.
