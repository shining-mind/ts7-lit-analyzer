# Command-line host

`analyzer-cli` runs Lit analysis on saved files for developers and CI.

**Which files and settings apply, how should the command present the results and when should it fail?**

## Command orchestration

- Select one configured project. Parse command-line values in the CLI, reuse core's validation of project settings and apply only explicit overrides.
- Validate and deduplicate the entire selection before checking templates. Use one project session and submit one ordered batch by default. Release the session on every exit path.
- With [`--fail-fast`](../../openspec/specs/cli-diagnostics/spec.md#requirement-file-boundary-early-termination), stop after the first complete file that makes the run fail. Preserve access to component registrations from files whose templates have yet to be checked.

## Outcome and presentation

**Presentation must preserve the outcome.** Use the same totals and failure criteria for early termination, the report and the exit code. Changing format, color, destination or detail level must preserve the stopping point and result when output succeeds.

- Count all warnings returned by core before filtering. With one warning, `--quiet --max-warnings 0` hides the details, reports one warning and exits `1`. Keep incomplete coverage separate from diagnostic totals and the warning budget. Apply `--fail-on-incomplete` independently.
- Preserve rule IDs, messages, severities and original ranges. Load source text for formatting only when visible details require it. Keep logs on stderr and send the report to stdout or the requested file.
- Preserve the [exit contract](../../openspec/specs/cli-diagnostics/spec.md#requirement-analysis-coverage-and-exit-status). Publish completed checks with status `0` for success or `1` for a policy failure. [Disabled analysis](../../openspec/specs/cli-diagnostics/spec.md#scenario-analysis-disabled) leaves stdout and the report file untouched. Usage, selection, execution or output failures take precedence and return `2`. Never publish a partial report or overwrite an input.

## Entry points and limits

- The public command is `ts7-lit-analyzer` (`src/bin.ts` builds to `dist/bin.js`). The package root currently exports no programmatic API. Keep command internals private.
- Use `@ts7-lit-analyzer/analyzer-core` for analysis and its `./project-settings` export for shared configuration. Do not import discovery, editor code or another package's internal modules. Do not create a checker, parse templates or reclassify findings in a formatter.

## Architecture notes

- [BD-8](../../docs/known-deviations.md#bd-8-core-interprets-command-line-spellings-of-rule-levels) describes how the CLI normalizes argument spellings before shared validation. Preserve the distinction between command-line strings and typed project values.
- [BD-9](../../docs/known-deviations.md#bd-9-cli-outcome-calculation-is-split-across-modules) documents how the CLI shares one outcome. Keep policy decisions out of formatters and test the same selection across formats.

## Required checks

From the workspace root, follow the [tooling guide](../../.agents/docs/tooling.md). Run `pnpm --filter @ts7-lit-analyzer/analyzer-cli test` for CLI changes. Check output streams, file reports, totals and exit codes for the affected options. Use `pnpm test:integration` for diagnostic compatibility and `pnpm test:e2e` for the installed command. For runtime changes measure the same selection and options before and after the change.
