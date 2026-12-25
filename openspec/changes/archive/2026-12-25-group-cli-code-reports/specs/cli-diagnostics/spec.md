## MODIFIED Requirements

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

## ADDED Requirements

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
