# Design

## Context

See [proposal.md](proposal.md) for [#24](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/24). The version-only bin has two callers that assume no arguments print the version. The CLI module exports nothing. Its only workspace dependency is the analyzer core.

The pinned `lit-analyzer@2.0.3` and [upstream CLI](https://github.com/runem/lit-analyzer/tree/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/cli) provide the comparison. From `tests/fixtures/legacy`, run `node_modules/.bin/lit-analyzer src/incompatible-type-binding.ts --format list --noColor` and repeat with `code` and `markdown`. The invalid property produces one error with or without `--strict`. The same source in the configured TS7 consumer gives one error over `[182, 187)` and no issues.

| Behavior         | Legacy                                                                | Proposed CLI                                                                    |
| ---------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| No inputs        | `src/**/*.{js,jsx,ts,tsx}`                                            | `.` relative to the invocation                                                  |
| Project          | Compiler options from nearest config or defaults, inputs become roots | Nearest configured project or explicit `--project`, preserve program membership |
| Output           | `code`, `list`, `markdown`, `--noColor`                               | Same formats, `--no-color` keeps the rule and range visible                     |
| Start of `count` | List `6:3`, Markdown `6:4`                                            | `6:4–6:9` in every format, exclusive end                                        |
| Empty glob       | Prints a failure and zero problems, exits 0                           | Identifies the input on stderr, exits 2                                         |

## Goals / Non-Goals

Keep invocation, file selection, presentation and process lifetime in the CLI. Keep tag identity, public component discovery, binding semantics and diagnostic production behind the core package export.

This slice covers one configured project per invocation. Multi-project routing, inferred projects, editor behavior and rule configuration are deferred. Legacy `--strict`, `--rules.*`, `--quiet`, `--maxWarnings`, `--failFast`, `--outFile` and plugin options are outside this first contract. Reject unsupported CLI options explicitly. The baseline uses `--strict`, but the verified property mismatch also fails without it. Accepting a flag that promises a different ruleset would mislead users.

## Decisions

### Parse arguments with Commander

Declare `commander@14.0.3` as a direct runtime dependency of `packages/analyzer-cli` and `@commander-js/extra-typings@14.0.0` as a development dependency. Keep the two packages on compatible major and minor versions. Import `Command` and `Option` from `commander`. Place this ambient declaration in `packages/analyzer-cli/src/commander.d.ts` without top-level imports or exports so the CLI build and tests infer option types without loading the typings package at runtime.

```typescript
declare module 'commander' {
  export * from '@commander-js/extra-typings';
}
```

Use the typed command chain to declare variadic inputs, `--project` and the three `--format` choices with `code` as the default. Use dash-case for multiword long options. Register `.option('--no-color')` without a camelCase alias. Commander exposes `opts().color` as a boolean. It defaults to `true` and becomes `false` when the flag is present. Pass this value directly to the renderer as permission to use color. Markdown always stays free of ANSI styling.

Commander supplies help and version output. Use `exitOverride()` to return control to the host before starting the provider. Preserve status 0 for help and version. Map usage errors to status 2 exactly once because Commander's default status 1 is reserved here for analysis errors.

Include the CLI's resolved `commander` archive in the offline packaging test. Verify the installed command runs without `@commander-js/extra-typings`.

### Resolve inputs separately from the project

Use Node 26 filesystem globbing. Keep the invocation directory for display paths and expansion even when the configuration lives elsewhere. Pass the absolute configuration and its containing directory to a consumer session.

Let TS7 interpret compiler settings, imports and references. Exit 2 if the configuration is missing or TS7 cannot open the configured project. If TS7 opens it despite an unknown option or recoverable syntax error, proceed with the resulting project. The CLI does not independently parse or lint the configuration.

Resolve existing literal files and directories before interpreting patterns. Expand recursive directory inputs using the extensions in [cli-diagnostics](specs/cli-diagnostics/spec.md). Prune dependency and VCS trees before traversal, avoid following directory symlink cycles, and reject declaration files including `.d.mts` and `.d.cts`. Normalize paths and deduplicate before checking membership. Track explicit file requests separately from broad matches so an excluded file cannot disappear behind a successful directory argument.

Use the public registry's `validateProjectSourceFile` for admission. The engine first rejects dependency paths under `node_modules`, then checks program membership for other files. Program membership alone would admit imported dependencies, while a root-list check would lose imported project sources. Keep this policy in the engine.

Skip ineligible matches during broad traversal. If an explicitly requested file fails admission, identify its path and reject the entire selection with exit 2 before template analysis. The engine checks dependencies again when `collectScope` receives `projectSourcesOnly: true`. Unselected dependencies remain available for component discovery.

### Admit the batch once

Create a lazy registry through `createRegistrySession` in consumer mode. Use the existing spawned TS7 client with external code disabled. Admit the selected set together using `collectScope(files, {projectSourcesOnly: true})` before calling `createTemplateAnalysisSession` and awaiting `analyzeFile` for each sorted file. The selected set is the CLI host's open set for this invocation. Unselected imports still contribute member semantics.

This avoids growing the graph once per file. One experiment against the 29 legacy sources returned one snapshot ID, one diagnostic and no issues. Concurrent per-file analysis could invalidate another operation's generation during enrichment. Keep per-file calls sequential and let the existing provider batch independent work. Retain only what is needed for output and totals. Await registry disposal in a finally block and set the exit code after cleanup so output can drain.

### Map once and render three ways

Build one line-start index per reported source using the text as seen by TS7. Preserve UTF-16 offsets, CRLF and any leading BOM convention verified against core. Map both endpoints of each half-open span. Never search the line for the binding text. Use stable relative paths, source positions and rule or issue codes for ordering. Preserve the core message including its punctuation.

A shared presentation record feeds the source excerpt and marker, compact list and escaped Markdown tables. Keep the range visible when colors are disabled. Keep progress chatter out of Markdown so redirected output is a usable document.

### Separate findings from coverage and process failures

Use `TemplateAnalysisResult.diagnostics` for problem totals and `issues` for an explicitly incomplete coverage section. A child interpolation such as `${name}` already produces an unsupported-binding issue. Failing the process for every such issue would make ordinary templates unusable with the current checks. Show the code and message even when no range exists. Do not invent a rule severity or claim full verification.

Use status 0 for a finished run without errors, 1 for a finished run with errors and 2 for a failed invocation or operation. A failure wins over earlier findings. Keep completed reports on stdout and actionable invocation or runtime failures on stderr.

## Risks / Trade-offs

- Broad directory scans can be expensive → prune before descent, deduplicate before validation and reuse the configured session across files.
- A clean exit can include unsupported regions → label incomplete coverage prominently and count issues separately in all formats. Document what status 0 guarantees.
- A local function named `html` would yield a misleading passing fixture → require a failing companion example with a canonical `lit-html` declaration and verify the installed executable separately from the real Lit baseline.

## Migration Plan

Move both existing version assertions to `--version` together with the bin change. Keep the legacy baseline intact and compare results from the same source. Document the command, statuses and partial parity once tested. A rollback restores the old entry point and both version invocations together. No persisted project data changes.
