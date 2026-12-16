# Spec Delta

## ADDED Requirements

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
