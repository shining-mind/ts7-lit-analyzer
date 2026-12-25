## ADDED Requirements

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
