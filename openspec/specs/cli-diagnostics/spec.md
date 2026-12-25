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

The CLI SHALL use the core's async spawned TS7 provider and treat selected sources as open for this invocation. It SHALL count every returned diagnostic and report each visible one with the original file, rule ID, severity, message and range. It MUST NOT infer binding validity, require a manifest or analyze templates in unselected files. Only quiet mode may hide warning details. It SHALL release the session on success and failure.

#### Scenario: Invalid and valid bindings in the same source

- **WHEN** the command checks `tests/fixtures/legacy/src/incompatible-type-binding.ts` in its configured project
- **THEN** it reports exactly one `no-incompatible-type-binding` error for `count` in `.count=${'bad'}` on line 6 and none for the numeric binding on line 4
- **AND** it uses the public API of the imported counter even when the counter source is outside the selection

#### Scenario: Other diagnostics from the same core

- **WHEN** the selected sources also produce boolean or event binding diagnostics
- **THEN** the report includes them exactly once with the same evidence as direct core analysis

### Requirement: One template batch per CLI selection

For enabled analysis without `--fail-fast`, the CLI SHALL submit its full validated, deduplicated selection to the core as one ordered template batch. It SHALL preserve the sequential command's file count, diagnostic and issue attribution, report ordering, formatting and exit status. It MUST NOT emit a completed report for a failed batch.

#### Scenario: Overlapping selections with mixed results

- **WHEN** a directory, glob and explicit file overlap and the selected files contain errors, warnings, incomplete checks and a file without findings
- **THEN** the CLI requests one batch in stable selection order and counts each eligible file once, including the file without findings
- **AND** code, list and Markdown reports match sequential output, including rule IDs, messages, severities, original ranges, totals and separate coverage summaries or details for the requested format and options
- **AND** an issue without a filename uses its consumer's filename and an explicit originating filename is preserved

#### Scenario: Dependencies and unselected consumers

- **WHEN** selected consumers use shared and distinct components from an imported dependency or an unselected local source with its own invalid template
- **THEN** the dependency and local source supply metadata without adding files or findings to the report
- **AND** an explicitly selected ineligible input still fails selection before a batch starts

#### Scenario: Completion and late failure

- **WHEN** a batch completes with only warnings or issues under the default exit policy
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

The CLI SHALL write the report and summary to stdout unless `--out-file` selects a report file. All formats SHALL show both endpoints of each diagnostic as one-based UTF-16 line and column positions with an exclusive end. The default `code` format SHALL mark the affected source, `--format list` SHALL give compact entries and `--format markdown` SHALL emit Markdown tables. `--no-color` SHALL suppress ANSI styling without hiding the range.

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

A completed check SHALL exit 1 for any error, exceeded warning budget or requested failure on incomplete coverage, and 0 otherwise. It SHALL report incomplete coverage separately, exclude issues from diagnostic totals and preserve each issue's code, message and available location in detailed output. A usage, selection or execution failure SHALL exit 2 with an actionable message on stderr, even after earlier diagnostics. It MUST NOT present a failed run as a completed check.

#### Scenario: Valid input

- **WHEN** a valid numeric binding produces no diagnostics or issues
- **THEN** the command reports zero problems, exits 0 and leaves stderr empty

#### Scenario: Unsupported syntax alongside a checked binding

- **WHEN** under the default exit policy core reports a child interpolation with unresolved rendering semantics and a checked numeric binding
- **THEN** the report shows a separate coverage count, including the issue details when requested, with exit 0 for no errors or 1 for an incompatible binding, and empty stderr
- **AND** a missing issue range never produces an invented location

#### Scenario: Invalid request or empty selection

- **WHEN** an option or format is unsupported, the configuration is missing, TS7 cannot open the selected project, an explicit file is ineligible, a supplied glob matches nothing, or no eligible inputs remain
- **THEN** the command identifies the problem on stderr and exits 2 without a clean summary

#### Scenario: Execution cannot finish

- **WHEN** a file cannot be read or the provider fails during the run
- **THEN** the command identifies the failed operation on stderr, exits 2 and finishes cleanup before terminating

#### Scenario: Warning-only report

- **WHEN** under the default exit policy a selected source produces only an unsuppressed `no-unclosed-tag` warning
- **THEN** code, list and Markdown retain its ID, message, original range and warning severity, count one warning and zero errors, and exit 0

#### Scenario: Errors, warnings and coverage issues

- **WHEN** under the default exit policy a selected source has one warning, one error and one incomplete check
- **THEN** the CLI counts one warning and one error, reports the issue separately from both totals and exits 1
- **AND** if HTML suppression hides only the error, the warning and issue remain and the exit status becomes 0

### Requirement: Declaration-backed CLI checks

The CLI SHALL use the same verified dependency metadata and checker evidence as core for the selected project. Supplemental reads MUST NOT expand the template selection, start a project for each dependency or change the exit status policy.

#### Scenario: Consumers share one library

- **WHEN** two selected templates use a component whose attribute mapping comes from a linked dependency
- **THEN** the CLI checks both consumers in the selected project and counts only the selected source files
- **AND** a proven incompatible value produces the same diagnostic as core and exit code 1

#### Scenario: A missing artifact prevents a required check

- **WHEN** an optional dependency artifact is unavailable and the only remaining finding is an incomplete binding check
- **THEN** the CLI reports incomplete coverage separately and by default exits 0 without a fabricated error
- **AND** an independently established error still yields exit code 1 and an execution failure still yields exit code 2

#### Scenario: An unchanged declaration spans three runtime outcomes

- **WHEN** a CLI selection uses `appearance` with a valid CEM mapping to `variant` and no independent attribute evidence
- **THEN** a declaration-only install recognizes the alias and reports any missing required conversion separately
- **AND** a denied read or unsupported installed transform retains the independently matched manifest alias, reports remaining gaps and produces no speculative unknown-name or incompatible-value finding
- **AND** a readable implementation that verifies the mapping and String conversion clears those gaps for a compatible string literal

#### Scenario: The installed alias supersedes field documentation

- **WHEN** a JS-only rebuild replaces documented `appearance` with `variant-name` and absence of the old name is proven
- **THEN** the CLI uses the new mapping and follows the same unknown-attribute rule setting and source ranges as core for the displaced name
- **AND** reversing the order of the two consumers does not change the normalized findings or coverage

### Requirement: Analyzer configuration in the selected TypeScript project

The CLI SHALL read the unique effective `compilerOptions.plugins` entry named `ts7-lit-analyzer` as data. It MUST NOT load plugin code, require an installed plugin, search per input file or read a separate analyzer configuration. Settings SHALL follow the selected tsconfig including JSONC and inherited plugin array replacement.

#### Scenario: Explicit project controls configuration

- **WHEN** the current directory and a project selected with `--project` have different analyzer settings and positional arguments include overlapping files, directories and globs
- **THEN** only the selected project's settings apply, paths resolve from the working directory and each eligible file is checked once
- **AND** comments, trailing commas and unrelated plugins do not prevent analysis, even when no plugin packages are installed

#### Scenario: Inherited plugins and anchored paths

- **WHEN** a child extends a base with analyzer settings and the command runs from a nested directory
- **THEN** inherited rule values survive even if the compiler exposes only a plugin name in normalized options
- **AND** a relative base and local HTML data resolve from their respective declaring files
- **AND** later bases with explicit plugin arrays replace earlier arrays, including a package-provided base, and a child `plugins: []` removes inherited settings

#### Scenario: Legacy and unrelated entries

- **WHEN** only the legacy `ts-lit-plugin` entry configures Lit
- **THEN** stderr gives one migration notice naming `ts7-lit-analyzer` and analysis uses command-line overrides and defaults
- **AND** when both names exist only the new entry applies, with no migration notice
- **AND** unrelated or unnamed entries supply no analyzer settings

#### Scenario: Invalid settings and unrelated compiler errors

- **WHEN** the effective array has duplicate `ts7-lit-analyzer` entries, or a selected setting is unknown, malformed or unsupported
- **THEN** the CLI identifies the project, offending option and reason on stderr and exits 2 before template checks, without a completed report
- **AND** unrelated recoverable TypeScript diagnostics retain the existing project selection behavior
- **AND** help and version work without reading project settings

### Requirement: Explicit configuration compatibility

The CLI SHALL normalize analyzer settings for one core session. The default or strict profile applies first, then deprecated settings, then explicit configured rule levels, then explicit CLI overrides per rule. Absent flags MUST NOT reset configured values. All rule decisions and HTML suppression SHALL remain in the core.

#### Scenario: Per-rule settings and flags

- **WHEN** the project selects `strict: true`, disables `no-unclosed-tag` and enables `no-unknown-event` as an error
- **THEN** `--rules.no-unknown-event warn` changes only that rule and preserves all other settings
- **AND** `--no-strict` selects the default profile while retaining explicit levels, and `--strict` selects the strict profile
- **AND** repeated CLI assignments to the same rule use the last value, with both space and equals syntax
- **AND** a suppressed diagnostic counts toward neither the warning budget nor early termination, while independent issues remain visible

#### Scenario: Migrate legacy levels

- **WHEN** a supported rule receives a canonical level, legacy scalar or one-element configuration array
- **THEN** `off`, false and 0 disable it, `on`, `warn`, `warning`, true and 1 select warning, and `error` and 2 select error
- **AND** CLI scalar spellings have the same meaning, while invalid levels, unknown IDs and extra array parameters fail with status 2

#### Scenario: Migrate legacy aliases

- **WHEN** the new entry enables `skipMissingImports`, `skipUnknownTags`, `skipUnknownAttributes`, `skipUnknownProperties` or `skipUnknownSlots`
- **THEN** the matching missing-import or unknown-name rule is off unless explicitly overridden
- **AND** `checkUnknownEvents: true` selects warning for `no-unknown-event` and `externalHtmlTagNames` supplies global tags only when `globalTags` is absent
- **AND** `skipTypeChecking: true` disables exactly `no-invalid-boolean-binding`, `no-noncallable-event-binding`, `no-boolean-in-attribute-binding`, `no-complex-attribute-binding`, `no-nullable-attribute-binding`, `no-incompatible-type-binding` and `no-incompatible-property-type` before explicit overrides
- **AND** false skip flags leave the selected profile intact

#### Scenario: Select template languages

- **WHEN** `htmlTemplateTags` includes `view` and `cssTemplateTags` includes `theme.sheet`
- **THEN** the respective documents match a directly configured core session, canonical Lit aliases remain recognized and the configured CSS and SCSS documents participate in CSS validation
- **AND** an invalid tag or overlapping language assignment exits 2

#### Scenario: Explicitly unsupported settings

- **WHEN** `securitySystem` is absent or `"off"`
- **THEN** the ordinary TS7 checks apply
- **WHEN** it is `"ClosureSafeTypes"` or another unsupported value
- **THEN** the command exits 2 with the option and unsupported value, without running a replacement type policy
- **AND** requests for import-depth limits, editor formatting or suggestion options and unknown options receive actionable errors rather than silent acceptance

#### Scenario: Analysis disabled

- **WHEN** a valid analyzer entry sets `disable: true`
- **THEN** the CLI explicitly reports disabled analysis on stderr, exits 0 without selection or template checks, and leaves stdout and any report file untouched
- **AND** `--fail-on-incomplete` makes this a policy failure with status 1 and no clean summary
- **AND** invalid arguments and invalid analyzer settings still exit 2

#### Scenario: Configure CSS validation

- **WHEN** `skipCssChecks` is true in the selected analyzer settings
- **THEN** CSS validation is off until overridden by `rules.no-invalid-css` or `--rules.no-invalid-css`
- **AND** the ordinary warning and error exit policies apply to reported CSS findings

### Requirement: Global and custom HTML inputs

The CLI SHALL accept `globalTags`, `globalAttributes`, `globalEvents` and `customHtmlData`. The latter accepts inline HTML Data version 1 or 1.1, a local JSON path or an array of both. It SHALL provide the same diagnostic results and issues as a directly configured core session.

#### Scenario: Multiple sources of documented names

- **WHEN** one data file supplies a tag and a second inline object supplies global attributes, events derived from `on*` attributes and named value sets
- **THEN** all applicable names and choices coexist with explicit global lists, with exact source ranges preserved
- **AND** the HTML data files do not become selected templates or project roots

#### Scenario: Finite custom values and CI policy

- **WHEN** each input is checked separately against configured `tone` choices `dark` and `light` at default error severity with no unrelated findings
- **THEN** the CLI matches direct core findings, issue codes, counts and ranges with and without `--fail-on-incomplete` according to this table

| Expression type or result                    | Incompatibilities | Incomplete checks | Default status | With `--fail-on-incomplete` |
| -------------------------------------------- | ----------------- | ----------------- | -------------- | --------------------------- |
| Allowed literal union                        | 0                 | 0                 | 0              | 0                           |
| Broad string                                 | 1                 | 0                 | 1              | 1                           |
| Union of an allowed and a disallowed literal | 1                 | 0                 | 1              | 1                           |
| Opaque directive alone                       | 0                 | 1                 | 0              | 1                           |
| Disallowed literal or opaque directive       | 1                 | 1                 | 1              | 1                           |

#### Scenario: Invalid data

- **WHEN** a list contains invalid names, a data file is unreadable, a remote URL is supplied, JSON or data shape is invalid, a value set is missing or the version is unsupported
- **THEN** the CLI identifies the setting and offending input on stderr, exits 2 and publishes no report
- **AND** no remote fetch or configuration code execution occurs

### Requirement: Warning and incomplete coverage policies

The CLI SHALL accept `--max-warnings N` for safe integers from zero upward or -1 for unlimited (default), `--quiet` to hide warning details and `--fail-on-incomplete` to fail on reported coverage issues. It SHALL count unsuppressed warnings before filtering. The strict profile alone MUST NOT change the interpretation of coverage.

#### Scenario: Warning budget boundary

- **WHEN** the selection produces one warning and no errors
- **THEN** a limit of 1 or -1 exits 0, and a limit of 0 exits 1 with an explanation even under `--quiet`
- **AND** quiet reports retain the warning total, errors, incomplete coverage and policy failure reason in every format
- **AND** an empty, fractional, unsafe or nonnumeric limit or a value below -1 exits 2

#### Scenario: Strict CI independent of the rule profile

- **WHEN** the only finding is an unresolved check, including a missing declaration-backed conversion
- **THEN** the default exit status is 0 even with `--strict`, and `--fail-on-incomplete` exits 1 with the same issue and zero errors
- **AND** any combination of errors, exceeded warning budget and requested failure on issues exits 1, while execution or output failure takes precedence with status 2

### Requirement: File-boundary early termination

With `--fail-fast` the CLI SHALL validate the whole selection first, share one project and stop template checks after the first complete file that makes the invocation fail policy. Its ordered findings through that file SHALL equal the corresponding consumer results of a full run. It MUST distinguish a deliberate stop from an execution failure.

#### Scenario: Earlier consumers need later metadata

- **WHEN** A has one allowed warning, B has two warnings exceeding a budget of one and C supplies a registration used by A
- **THEN** A and B have their full results, C supplies metadata without a template rule pass, and the report identifies two of three files checked and exits 1
- **AND** `--quiet` does not change the stopping point
- **AND** without any failing file all selected files are checked and the report matches the ordinary run

#### Scenario: Error and coverage stop conditions

- **WHEN** A has only coverage issues, B has an error and C has additional diagnostics
- **THEN** the stop occurs after B by default and after A with `--fail-on-incomplete`
- **AND** all findings of the stopping file remain eligible even if their source locations refer to other files

#### Scenario: Invalid later input or failed check

- **WHEN** an explicit invalid input follows a failing file, or analysis fails before a policy stop
- **THEN** selection fails before template work in the first case, either failure returns 2, no partial report is published and any opened session is disposed once

### Requirement: Report destinations and operational logging

The CLI SHALL support `--out-file <path>` relative to the invocation directory. A successful report, including status 1, SHALL replace the destination with one UTF-8 report. Debug and logging output SHALL use stderr independently of report format, quiet presentation and destination.

#### Scenario: Redirect or replace

- **WHEN** a completed report is redirected to an existing regular file
- **THEN** it replaces the previous bytes, stdout is empty and the result matches the same format on stdout with color disabled
- **AND** default stdout output remains available without the option

#### Scenario: Failed output

- **WHEN** selection, analysis, cleanup or rendering fails, or a report cannot be written or replaced
- **THEN** stderr identifies the failure, status is 2 and earlier file contents survive without a partial report
- **AND** temporary files are removed without changing the existing destination

#### Scenario: Protect every configuration and selected source input

- **WHEN** `--out-file` identifies any selected source, the selected tsconfig, any resolved base config or any external `customHtmlData` file
- **THEN** the CLI rejects publication with status 2, identifies the conflict on stderr, writes no report and leaves the original bytes and links intact
- **AND** direct and normalized paths, symbolic links including linked parent directories, and hard links where supported receive the same protection
- **AND** the protection includes transitive and overridden bases and files selected but skipped after a fail-fast stop, even if the check would otherwise exit 1

#### Scenario: Logging levels

- **WHEN** a caller runs a normal check with `logging` absent or `off` and no debug flag
- **THEN** no operational logs appear
- **WHEN** the caller requests a logging level
- **THEN** `error` retains failures, `warn` also includes operational warnings, `debug` identifies the selected project, configuration source, effective profile, selection counts and stop reason, and `verbose` also identifies checked files and phase durations
- **AND** `--debug` requests at least debug detail, mandatory errors and migration notices always remain visible, and operational output never includes source text or changes diagnostic totals
- **AND** unsupported levels exit 2 and help documents the new flags with dash-separated spelling, including rejection of `--outFile`, `--maxWarnings` and `--failFast`

### Requirement: Consistent outcome for a completed selection prefix

The CLI SHALL accumulate errors, warnings and coverage issues once per completed file. It SHALL use one outcome with all applicable structured failure reasons for early termination, debug logging, reporting and policy status. For identical completed results and policies the totals, reasons and status SHALL agree across full and early runs, code, list and Markdown, quiet and ordinary output, and successful report destinations.

#### Scenario: An allowed warning precedes a failing file

- **WHEN** A uses a registration from C and has a bad write and one warning, B has two warnings, and the caller selects A through C with `--rules.no-incompatible-type-binding off --fail-fast --max-warnings 1`
- **THEN** A and B complete, C supplies registration evidence without a template check, and the result has zero errors, three warnings, a budget failure with limit one and exit 1
- **AND** quiet output retains the failure explanation and counts for two of three files while hiding warning details
- **AND** enabling the bad write error stops after A and retains both its warning and its error

#### Scenario: Independent reasons on the same prefix

- **WHEN** a completed file brings the totals to one error, one warning and one coverage issue with a zero warning budget and failure on incomplete coverage enabled
- **THEN** the outcome identifies all three reasons and exits 1 after publication
- **AND** disabling either optional policy removes only its own reason, leaving identical findings and counts
- **AND** an issue alone never consumes the warning budget and fails only under `--fail-on-incomplete`

#### Scenario: Successful, disabled and failed execution paths

- **WHEN** all selected files are clean
- **THEN** the result has zero findings, no failure reasons and exit 0
- **WHEN** valid settings disable analysis
- **THEN** the disabled notice goes to stderr, stdout and the destination stay untouched, and only `--fail-on-incomplete` changes the status from 0 to 1
- **WHEN** analysis, cleanup, rendering or publication fails even after policy failures
- **THEN** the CLI reports the failure on stderr and exits 2 without publishing a completed report or replacing a protected input or previous report

### Requirement: Grouped code diagnostics

The default `code` report SHALL group visible errors first and warnings second, then show incomplete coverage separately. Within each severity it SHALL print one unambiguous file heading per file and order findings by original range with deterministic ties. Each diagnostic SHALL retain its message, rule ID, original one-based UTF-16 range and marked source excerpt. The report SHALL remain readable without color.

#### Scenario: Two bad writes alongside a missing member

- **WHEN** a file contains two incompatible writes and one unresolved property, and a lexically earlier file has one warning
- **THEN** both errors share one heading and precede the warning even with `--no-color`
- **AND** the summary gives three problems in two affected files, checked file count, two errors and one warning
- **AND** `--quiet` removes the warning details while retaining the same counts, errors and policy result

#### Scenario: Distinguishable long paths and exact ranges

- **WHEN** long paths share a basename and trailing directories, a file has both severities, and tabs and non-BMP characters precede the marked text
- **THEN** headings shorten long paths where possible and keep enough directory components to distinguish them consistently across groups
- **AND** each file contributes once to the affected count regardless of severity, with accurate exclusive range ends and visible markers

#### Scenario: Checked files without diagnostics

- **WHEN** some completed files contain only coverage issues or no findings, and others were skipped after a policy stop
- **THEN** only files with errors or warnings count as affected, all completed files count as checked, and an early stop also shows the full selection count
- **AND** a clean selection shows zero problems, zero affected files and both zero severity totals

### Requirement: Coverage detail and source access

The CLI SHALL summarize incomplete checks in `code` by default, showing the issue count and how to request details with `--show-incomplete`. It SHALL document this flag in help. List and Markdown SHALL retain their existing layouts, detailed coverage, ordering and summaries with or without the flag. Formatting SHALL read a source only when a visible detail needs a location, at most once per file.

#### Scenario: Many incomplete checks

- **WHEN** one or hundreds of issues occur alongside diagnostics or on their own
- **THEN** default code output shows the coverage count without individual issues and keeps the diagnostic summary visible
- **AND** `--show-incomplete` supplies all issue codes, messages and available locations in a distinct coverage section even under `--quiet`, without fabricating a missing range
- **AND** neither option changes the warning budget, failure reasons, stopping file, exit policy or report destination

#### Scenario: Hidden and mixed ranges

- **WHEN** a file has only quiet warnings in any format, only summarized issues, or only visible details without ranges
- **THEN** formatting reads no source for that file
- **WHEN** a file has a visible ranged error alongside hidden warnings, or multiple visible ranged details across sections
- **THEN** formatting reads that source once and preserves every visible range, including the error excerpt in code
- **AND** an unreadable source required for a visible range still fails publication with exit 2

### Requirement: Command-line rule level conversion

The CLI SHALL convert only the exact arguments `false`, `true`, `0`, `1` and `2` to the corresponding Boolean or number before shared validation. It SHALL preserve supported textual levels and validate each occurrence. Only explicit overrides SHALL apply, after successful project validation.

#### Scenario: Equivalent flags and saved levels

- **WHEN** a caller sets `--rules.no-unknown-event` to any of the five spellings using a space or equals sign
- **THEN** the resulting event diagnostics match a project using the corresponding typed value or a single-element array containing it
- **AND** the last valid assignment wins over earlier valid flags and configured levels for this rule alone

#### Scenario: Saved profile parity

- **WHEN** both hosts analyze the same saved files in one project with valid shared settings, no explicit overrides and no host-specific inputs
- **THEN** CLI and editor agree on file, rule ID, severity, message and original UTF-16 range before presentation filters

#### Scenario: Text in a saved profile

- **WHEN** the saved rule contains a string spelling of a Boolean or number, directly or inside a single-element array, and a valid CLI override targets that rule
- **THEN** the CLI identifies the project and invalid rule on stderr, exits 2, emits no completed report and preserves an existing report file

#### Scenario: Invalid flag independent of settings

- **WHEN** a valid project receives an invalid flag value such as `02`, `TRUE`, ` 2` or `[2]` even before another valid occurrence
- **THEN** the command identifies the rule and invalid input on stderr, exits 2 and publishes no report

### Requirement: Navigable code report locations

The CLI SHALL label each visible `code` finding as `error`, `warning` or `incomplete`. In a styled VS Code terminal the start of each displayed range SHALL link to the original file at its one-based UTF-16 position, preserving the visible exclusive end and marked excerpt.

#### Scenario: Repeated findings beneath a long heading

- **WHEN** a file path contains spaces and a literal hash and its heading is shortened or wraps in the terminal
- **THEN** each range start links independently to the full file and its own line and column, including after an excerpt
- **AND** a coverage detail without a range has no location or link

#### Scenario: Styled labels and source markers

- **WHEN** a color code report shows errors, warnings and incomplete details
- **THEN** the labels and generated caret or bracket markers are red, yellow and cyan respectively
- **AND** the range and identifier are dim while the message and source text retain the terminal foreground

#### Scenario: Color summary

- **WHEN** a color code report ends
- **THEN** the CLI displays the problem count followed by error and warning totals in parentheses, including hidden warnings under `--quiet`
- **AND** the whole diagnostic total is bold red for errors or bold yellow for warnings alone, with a leading ✖
- **AND** a nonzero incomplete count appears separately in cyan on the same line and never counts as a problem
- **AND** only a clean run shows a green check, and a second line retains the checked and affected file counts and early stop information

#### Scenario: Plain and redirected reports

- **WHEN** the user selects `--no-color` or `--out-file`
- **THEN** the code report retains the same visible text with no styling or links
- **AND** non-interactive stdout, other terminals, list and Markdown receive no terminal hyperlinks
