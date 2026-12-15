# Spec Delta

## MODIFIED Requirements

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
