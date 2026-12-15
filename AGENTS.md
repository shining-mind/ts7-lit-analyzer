# TypeScript 7 Lit Analyzer

This is a public, English-language project developing type-aware Lit template diagnostics and editor features with TypeScript 7. The design-stage workspace contains four private packages: the analyzer core (`analyzer-core`), the TypeScript 7 component discovery engine (`cem-analyzer-ts7`), CLI, and VS Code extension. It uses Node 26, pnpm workspaces, strict TypeScript, Oxlint, Prettier, and Node.js tests. The architecture is a proposal; do not present planned functionality as implemented.

## Rules

- Treat every document linked under Routing as an integral, mandatory part of these instructions, not as optional guidance. Before each action, check whether a corresponding routed instruction applies and ensure you have read it before acting; comply with all applicable instructions.
- Keep source code, tests, fixtures, issues, specifications, and other project artifacts in English.
- Check the current branch, worktree and local changes before editing. Preserve other contributors' work. Leave changes uncommitted unless explicitly asked to commit. Only push, open PRs or update external services when requested.
- Every linked worktree must reside physically in `.worktrees/<name>` under the primary checkout. External directories and symlinks are prohibited.
- Track meaningful work in a GitHub issue and add it to the project board. Record blocking dependencies as issue relationships so the execution order is visible.
- Use issues for outcomes and progress. Elaborate substantial changes, requirements, scenarios, and implementation tasks in OpenSpec, linking the change and issue. Keep proposed work in `openspec/changes/` and verified behavior in `openspec/specs/`; sync or archive only after implementation and validation.
- For background OpenSpec implementation, follow Code Factory: plan one change or review one result at a time, use isolated worktrees, and respect the session-configurable `wip_limit` for dispatched but unaccepted changes (default: 3). When that limit is reached, review existing results instead of planning or dispatching another change.
- Preserve the distinction between actual capabilities, intended parity, and unverified TypeScript 7 or editor API assumptions.
- Follow established project patterns and package boundaries. Keep the analyzer core, TypeScript 7 semantic provider, CLI, and editor host separate.
- Source and target types used for assignability must belong to the same TypeScript project and snapshot. Never replace the TypeScript 7 checker with approximate assignability.
- Keep source code, fixtures, and documentation self-contained. Do not include private information, organization-specific paths, or services.
- Use strict TypeScript, explicit `.js` extensions for relative imports, and clear names. Document tooling exceptions and keep the Oxlint rule mapping honest about gaps.
- Add meaningful tests for changed behavior when the relevant test workflow exists. Do not add tests to packages that have no test setup unless the task includes establishing one.
- Run applicable checks locally. This project has no CI gate. For runtime changes, measure the affected scenarios before editing and after the change. Keep timings out of version control. Editor features require a real Extension Development Host.
- In the handoff, lead with the outcome, any blockers and remaining risks. Include the checks run, skipped checks and reasons. For a review, separate merge blockers from follow-ups and give a concrete fix and regression case for each finding.

## Compatibility with accepted specifications

- Before changing existing code, including fixes and refactors, identify the affected capabilities. Read their accepted requirements and scenarios in [openspec/specs](./openspec/specs/) and the relevant [change deltas](./openspec/changes/). Follow shared APIs across package boundaries and check callers outside the feature being changed.
- A merged PR can still have an active change awaiting archival. Check the current base and outstanding tasks before continuing. For a behavior-preserving refactor, use the existing scenarios and tests. Create a new change when the work introduces a substantial architecture or contract change.
- When addressing a change's `review.md`, verify findings against the current revision. Distinguish existing problems from regressions by checking the same case on the base. Preserve the reviewer's findings and track verified fixes in the change's `tasks.md`. If asked to update the report, record the resolution and evidence beside each finding.
- Preserve accepted behavior unless the task explicitly changes it. Fix accidental deviations in the implementation. For an intentional contract change, list each affected capability in the proposal and prepare its delta, design decisions, tasks, and regression cases before changing behavior. Never weaken an accepted requirement to make an implementation pass.
- Before reporting completion, compare the diff against the affected scenarios. Run the relevant tests and add regression coverage for changed behavior. Report the requirements checked, evidence, and any remaining gaps. For OpenSpec edits also run `pnpm exec openspec validate --all --strict`. Schema validation alone cannot establish behavioral compatibility.

## Routing

Read only the documents relevant to the task:

- [Project overview](./README.md) — when you need to understand project goals, current status, scope, or development commands
- [Monorepo layers and boundaries](./.agents/docs/architecture.md) — before starting a task when deciding where code should live and which package owns each responsibility
- [Architecture proposal](./docs/architecture.md) — before changing semantic analysis, architecture, milestones, or compatibility assumptions
- [Source development](./.agents/docs/develop.md) — before editing source, tests or scripts, including JavaScript probes
- [Adding a Lit rule](./packages/analyzer-core/README.md#adding-a-rule) — before changing rule decisions, precedence, shared semantics or rule tests
- [Research and legacy parity](./.agents/docs/research.md) — before comparing with legacy behavior, collecting evidence or writing probes
- [OpenSpec changes](./openspec/changes/) and [verified specifications](./openspec/specs/) — before implementing a feature or modifying existing code, including fixes and refactors. Also read the linked GitHub issue.
- [Worktrees](./.agents/docs/commit.md#worktrees) — before creating, transferring or removing a checkout
- [Code Factory](./.agents/docs/code-factory.md) — before planning, dispatching, reviewing, or reworking background OpenSpec implementations
- [Code Factory agent prompt](./.agents/docs/code-factory-agent-prompt.md) — before dispatching or resuming a Code Factory implementation agent
- [Tooling commands](./.agents/docs/tooling.md) — before running build, typecheck, lint, formatting, or test commands; also before changing tool configuration or versions
- [Local performance checks](./.agents/docs/performance.md) — before editing or reviewing runtime code or benchmarks. Use [paired comparisons](./.agents/docs/performance.md#compare-two-revisions) for core and discovery changes
- [Pull request requirements](./.agents/docs/pull-requests.md) — before preparing or reviewing a pull request
- [Commit requirements](./.agents/docs/commit.md) — before creating, amending, or reviewing a commit
- [Contributor guidelines](./CONTRIBUTING.md) and [commit requirements](./.agents/docs/commit.md) — before updating contributor guidance or DCO requirements
