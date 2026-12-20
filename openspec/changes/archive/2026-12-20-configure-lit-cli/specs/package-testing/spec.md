# Spec Delta

## ADDED Requirements

### Requirement: Standalone configured CLI

The packaging suite SHALL exercise the installed executable with only its production graph and a self-contained consumer. It MUST demonstrate configuration, diagnostic parity, status and output routing without workspace resolution, VS Code, a legacy analyzer or any installed language service plugin.

#### Scenario: An installed executable reads inherited settings

- **WHEN** a nested working directory runs the installed command with an explicit project that extends a JSONC base containing a `ts7-lit-analyzer` entry and local HTML data
- **THEN** the configured wrapper tag, HTML vocabulary and overridden diagnostic level apply without installing that plugin
- **AND** the same selected files, rule IDs, messages, severities, UTF-16 ranges and coverage agree with directly configured core results
- **AND** an unrelated plugin with a detectable initialization side effect is never executed

#### Scenario: CI controls survive packing

- **WHEN** the installed command runs a warning-only fixture with `--max-warnings 0 --quiet --out-file result.md --format markdown --debug`
- **THEN** status is 1, the file contains the warning total and explains the limit, stdout is empty and debug details appear only on stderr
- **AND** an issues-only invocation changes from 0 to 1 with `--fail-on-incomplete` without changing the issue classification
- **AND** an unsupported setting subsequently returns 2, identifies the setting and preserves the earlier report

#### Scenario: Protect inputs through the installed command

- **WHEN** the installed command targets each of a selected source, the project tsconfig, a direct base, an overridden transitive base and a local HTML data file as its report destination
- **THEN** each attempt returns 2, names the conflict on stderr, leaves stdout empty and preserves the input bytes and link entries
- **AND** the suite repeats these checks through normalized paths, symlinks, symlinked directories and hard links where supported, recording unavailable link modes explicitly
- **AND** a later selected source remains protected when an earlier error triggers `--fail-fast`
- **AND** a distinct existing report is atomically replaced on a completed check, including status 1, and an induced replacement failure preserves its previous bytes without temporary residue

#### Scenario: Default behavior remains independent

- **WHEN** the same consumer removes analyzer configuration and invokes the command without policy flags
- **THEN** existing clean and incompatible numeric binding cases retain their statuses and exact ranges and help and version still run from outside a project
