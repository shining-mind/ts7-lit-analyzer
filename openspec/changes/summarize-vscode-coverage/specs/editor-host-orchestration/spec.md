# Spec Delta

## ADDED Requirements

### Requirement: Coverage changes in Output

The host SHALL summarize accepted discovery and template coverage separately by project and issue code. At normal level it SHALL report counts for the first incomplete result, meaningful changes and recovery. It SHALL preserve the full issue lists and publication of Problems independently of log suppression.

#### Scenario: Repeated edits leave coverage unchanged

- **WHEN** a project first reports two unresolved imports and one template issue, then accepts the same issues in a different order after unrelated edits
- **THEN** normal Output identifies the project, issue sources, codes and counts once, without per-issue details
- **AND** changing revisions, generations or result ordering alone produces no further coverage entries
- **AND** ordinary diagnostics still update on each accepted publication

#### Scenario: The missing import changes

- **WHEN** an import changes from `./first.js` to `./other.js` in the same file with the same issue count
- **THEN** normal Output reports the change once without printing either module specifier
- **AND** a later change of affected file or issue code is also visible at equal counts

#### Scenario: Only the issue range changes

- **WHEN** two accepted publications differ only in the start or end of one issue's range, with the same project, source, code, file, module specifier and count
- **THEN** normal Output reports exactly one change for the affected group
- **AND** reordering the issues or editing outside the range while preserving all issue coordinates and other evidence produces no further coverage entry

#### Scenario: Partial and full recovery

- **WHEN** a previously incomplete project resolves all missing imports while a template issue remains and then repairs the template
- **THEN** Output identifies each recovered group once and reports no further recovery on clean runs
- **AND** a project that starts clean emits no recovery entry

### Requirement: Coverage history belongs to accepted project results

The host SHALL update coverage history only after accepting the entire project publication, including every document version in that publication. Scheduled and interactive publications SHALL compare against the last fully accepted coverage for the same resident project and server connection. Ordinary session replacement SHALL preserve this history. Eviction, project disposal and server replacement SHALL clear it.

#### Scenario: One document fails the version check

- **WHEN** a project has accepted coverage gaps and the next publication passes the version check for one document but fails it for another
- **THEN** the host emits no coverage change or recovery and preserves both discovery and template history for the entire project
- **AND** the next fully accepted publication compares with the last fully accepted one, even for the document that passed the check

#### Scenario: A rejected publication has different or empty coverage

- **WHEN** the last fully accepted publication reports a missing import and a template gap and the host rejects a publication with a different set of issues or no issues at all
- **THEN** neither rejected result changes history or emits a coverage entry
- **AND** accepting the original gaps again stays quiet and the first fully accepted clean publication reports each recovery once

#### Scenario: Rejected results cannot hide a change

- **WHEN** a cancelled, stale or failed run or a rejected document publication intervenes between two accepted results with identical gaps
- **THEN** the intervening work produces no coverage transition and the second accepted result stays quiet
- **AND** an accepted refresh after interactive enrichment reports any real transition against that same history

#### Scenario: Independent projects and server restart

- **WHEN** two projects report identical gaps and only one recovers
- **THEN** both initial summaries appear and only the repaired project reports recovery
- **AND** after eviction and recreation or server restart the next incomplete result for each recreated project appears as a first occurrence

### Requirement: Coverage details by logging level

Verbose and debug Output SHALL identify affected files, supplied ranges and available unresolved module specifiers in separate coverage details. Coverage reporting SHALL preserve resource and timing events, debug scheduling, cancellation and staleness information, and normal-mode instrumentation inactivity. It MUST NOT expose source bodies or ASTs.

#### Scenario: A user enables details without restarting

- **WHEN** the user switches from normal to verbose while an unresolved import and a template gap persist
- **THEN** the next accepted analysis shows their current details even if counts are unchanged
- **AND** absent ranges remain absent and the accepted-run performance summary contains no module specifiers

#### Scenario: Debug and return to normal

- **WHEN** the user enables debug, supersedes an analysis and switches back to normal
- **THEN** debug preserves detailed scheduling and rejection information and only accepted coverage is reported
- **AND** normal logging resumes without per-issue details, instrumentation or a duplicate summary for unchanged coverage
