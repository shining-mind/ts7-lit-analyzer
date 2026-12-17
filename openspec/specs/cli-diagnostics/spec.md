# cli-diagnostics Specification

## Purpose

Let developers check Lit bindings in selected project files from the command line and identify the exact source spans reported by the analyzer core.

## Requirements

### Requirement: Command and project selection

`ts7-lit-analyzer [options] [file|directory|glob ...]` SHALL select one configured project. It SHALL use the nearest `tsconfig.json` starting at the working directory and searching its ancestors unless `--project` names a configuration file or a directory containing `tsconfig.json`. Relative arguments SHALL resolve from the working directory.

#### Scenario: Run inside a package

- **WHEN** a caller runs the command in a directory under two ancestor configurations
- **THEN** the nearest configuration controls project membership and analysis

#### Scenario: Choose another configuration

- **WHEN** the caller runs `ts7-lit-analyzer --project packages/app/tsconfig.app.json packages/app/views`
- **THEN** the named configuration controls analysis and the input resolves from the caller's directory
- **AND** passing a directory to `--project` selects its own `tsconfig.json`

#### Scenario: TS7 can open a configuration with diagnostics

- **WHEN** TS7 opens the selected project despite an unknown compiler option or recoverable syntax error
- **THEN** the CLI continues with input selection and analysis without treating the configuration diagnostic alone as a failure

#### Scenario: Inspect the command outside a project

- **WHEN** the caller requests `--help` or `--version` without a project
- **THEN** the command prints usage with supported options and statuses or the package version respectively, returns 0 and starts no analysis

### Requirement: Project-owned input selection

With no positional inputs the CLI SHALL behave exactly as if given `.`. Directories SHALL recursively select JS and TS sources (`.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts`, `.cts`). The CLI SHALL combine files, directories and glob matches into a deterministic set of project-owned sources. It MUST NOT analyze declaration files or dependency sources as templates.

#### Scenario: Current directory includes files outside src

- **WHEN** the command runs without inputs in a project containing `src/app.ts` and `views/card.ts`
- **THEN** both eligible files are selected, even with only formatting options supplied
- **AND** running from `views` selects only the eligible subtree there even if the configuration is in the parent directory

#### Scenario: Overlapping selections

- **WHEN** inputs include `views`, `views/card.ts` and `"views/**/*.{ts,js}"`
- **THEN** each eligible source is checked once in stable path order and counted once

#### Scenario: Program membership controls admission

- **WHEN** a directory contains an imported local non-root source, an excluded non-member, a declaration file and a dependency tree
- **THEN** only eligible project sources including the imported source are selected
- **AND** an explicit non-member file fails selection even alongside a valid input

#### Scenario: Explicit dependency already belongs to the TypeScript program

- **WHEN** a caller supplies both a project source and a file under `node_modules` imported by that source
- **THEN** the CLI rejects the entire selection before analyzing any templates, identifies the dependency path on stderr and exits 2
- **AND** selecting the project source alone still allows analysis to use the dependency's public component API

### Requirement: Shared template analysis

The CLI SHALL use the core's async spawned TS7 provider and treat selected sources as open for this invocation. It SHALL report every returned diagnostic with the original file, rule ID, severity, message and range. It MUST NOT infer binding validity, require a manifest or analyze templates in unselected files. It SHALL release the session on success and failure.

#### Scenario: Invalid and valid bindings in the same source

- **WHEN** the command checks `tests/fixtures/legacy/src/incompatible-type-binding.ts` in its configured project
- **THEN** it reports exactly one `no-incompatible-type-binding` error for `count` in `.count=${'bad'}` on line 6 and none for the numeric binding on line 4
- **AND** it uses the public API of the imported counter even when the counter source is outside the selection

#### Scenario: Other diagnostics from the same core

- **WHEN** the selected sources also produce boolean or event binding diagnostics
- **THEN** the report includes them exactly once with the same evidence as direct core analysis

### Requirement: One template batch per CLI selection

The CLI SHALL submit its full validated, deduplicated selection to the core as one ordered template batch. It SHALL preserve the sequential command's file count, diagnostic and issue attribution, report ordering, formatting and exit status. It MUST NOT emit a completed report for a failed batch.

#### Scenario: Overlapping selections with mixed results

- **WHEN** a directory, glob and explicit file overlap and the selected files contain errors, warnings, incomplete checks and a file without findings
- **THEN** the CLI requests one batch in stable selection order and counts each eligible file once, including the file without findings
- **AND** code, list and Markdown reports match sequential output, including rule IDs, messages, severities, original ranges, totals and separate coverage issues
- **AND** an issue without a filename uses its consumer's filename and an explicit originating filename is preserved

#### Scenario: Dependencies and unselected consumers

- **WHEN** selected consumers use shared and distinct components from an imported dependency or an unselected local source with its own invalid template
- **THEN** the dependency and local source supply metadata without adding files or findings to the report
- **AND** an explicitly selected ineligible input still fails selection before a batch starts

#### Scenario: Completion and late failure

- **WHEN** a batch completes with only warnings or issues
- **THEN** the command exits 0 and a completed batch containing an error exits 1
- **WHEN** a later file fails after an earlier file has produced a finding internally
- **THEN** the command exits 2 with an actionable error on stderr, no partial report or success summary, and releases the session once before exit

### Requirement: Long option spelling

The CLI SHALL use lowercase, dash-separated names for multiword long options in argument parsing and help. It SHALL accept only `--no-color` to disable color.

#### Scenario: Discover the supported spelling

- **WHEN** a caller runs `ts7-lit-analyzer --help`
- **THEN** the help lists `--no-color` and omits the legacy spelling `--noColor`

#### Scenario: Reject the legacy spelling

- **WHEN** a caller passes `--noColor`
- **THEN** the CLI reports an unknown option on stderr and exits 2 before starting analysis

### Requirement: Consistent reports and ranges

The CLI SHALL write the report and summary to stdout. All formats SHALL show both endpoints of each diagnostic as one-based UTF-16 line and column positions with an exclusive end. The default `code` format SHALL mark the affected source, `--format list` SHALL give compact entries and `--format markdown` SHALL emit Markdown tables. `--no-color` SHALL suppress ANSI styling without hiding the range.

#### Scenario: Exact name in every format

- **WHEN** the counter fixture is checked in each format with `--no-color`
- **THEN** every report identifies `6:4` through exclusive `6:9`, omitting the dot and equals sign from the span
- **AND** the default format visibly marks `count` even without color and the summary counts one error

#### Scenario: Original source coordinates

- **WHEN** an earlier line ends in CRLF and a non-BMP character appears before a binding
- **THEN** each rendered position maps back to the original core offset without newline normalization or code-point counting

#### Scenario: Markdown special characters

- **WHEN** the diagnostic contains a union with a pipe or a file name contains Markdown punctuation
- **THEN** the Markdown report preserves the content and table structure without terminal control codes

### Requirement: Analysis coverage and exit status

A completed run SHALL exit 1 if it reports an error diagnostic and 0 otherwise. It SHALL display core analysis issues separately with code, message and available location, mark coverage incomplete and exclude them from diagnostic totals. A usage, selection or execution failure SHALL exit 2 with an actionable message on stderr, even after earlier diagnostics. It MUST NOT present a failed run as a completed check.

#### Scenario: Valid input

- **WHEN** a valid numeric binding produces no diagnostics or issues
- **THEN** the command reports zero problems, exits 0 and leaves stderr empty

#### Scenario: Unsupported syntax alongside a checked binding

- **WHEN** core reports a child interpolation with unresolved rendering semantics and a checked numeric binding
- **THEN** the report shows incomplete coverage and the issue separately, with exit 0 for no errors or 1 for an incompatible binding, and empty stderr
- **AND** a missing issue range never produces an invented location

#### Scenario: Invalid request or empty selection

- **WHEN** an option or format is unsupported, the configuration is missing, TS7 cannot open the selected project, an explicit file is ineligible, a supplied glob matches nothing, or no eligible inputs remain
- **THEN** the command identifies the problem on stderr and exits 2 without a clean summary

#### Scenario: Execution cannot finish

- **WHEN** a file cannot be read or the provider fails during the run
- **THEN** the command identifies the failed operation on stderr, exits 2 and finishes cleanup before terminating

#### Scenario: Warning-only report

- **WHEN** a selected source produces only an unsuppressed `no-unclosed-tag` warning
- **THEN** code, list and Markdown retain its ID, message, original range and warning severity, count one warning and zero errors, and exit 0

#### Scenario: Errors, warnings and coverage issues

- **WHEN** a selected source has one warning, one error and one incomplete check
- **THEN** the CLI counts one warning and one error, lists the issue separately and exits 1
- **AND** if HTML suppression hides only the error, the warning and issue remain and the exit status becomes 0

### Requirement: Declaration-backed CLI checks

The CLI SHALL use the same verified dependency metadata and checker evidence as core for the selected project. Supplemental reads MUST NOT expand the template selection, start a project for each dependency or change the exit status policy.

#### Scenario: Consumers share one library

- **WHEN** two selected templates use a component whose attribute mapping comes from a linked dependency
- **THEN** the CLI checks both consumers in the selected project and counts only the selected source files
- **AND** a proven incompatible value produces the same diagnostic as core and exit code 1

#### Scenario: A missing artifact prevents a required check

- **WHEN** an optional dependency artifact is unavailable and the only remaining finding is an incomplete binding check
- **THEN** the CLI reports incomplete coverage separately and exits 0 without a fabricated error
- **AND** an independently established error still yields exit code 1 and an execution failure still yields exit code 2

#### Scenario: An unchanged declaration spans three runtime outcomes

- **WHEN** a CLI selection uses `appearance` with a valid CEM mapping to `variant` and no independent attribute evidence
- **THEN** a declaration-only install recognizes the alias and reports any missing required conversion separately
- **AND** a denied read or unsupported installed transform yields incomplete attribute coverage without a speculative unknown-name finding
- **AND** a readable implementation that verifies the mapping and String conversion clears those gaps for a compatible string literal

#### Scenario: The installed alias supersedes field documentation

- **WHEN** a JS-only rebuild replaces documented `appearance` with `variant-name` and absence of the old name is proven
- **THEN** the CLI uses the new mapping and follows the same unknown-attribute rule setting and source ranges as core for the displaced name
- **AND** reversing the order of the two consumers does not change the normalized findings or coverage
