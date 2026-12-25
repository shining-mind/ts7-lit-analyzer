# Spec Delta

## ADDED Requirements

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
