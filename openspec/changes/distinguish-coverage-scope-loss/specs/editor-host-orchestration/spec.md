# Spec Delta

## MODIFIED Requirements

### Requirement: Coverage changes in Output

The host SHALL summarize accepted discovery and template coverage separately by project and issue code. At normal level it SHALL report counts for the first incomplete result, changes to nonempty groups and verified recovery. Recovery requires zero issues and continued observation of every owner of that group's preceding gaps. The host SHALL preserve the full issue lists and publication of Problems independently of log suppression.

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

#### Scenario: Closing the only affected consumer

- **WHEN** only B has a missing import and a template gap, A stays open and closing B removes it from both checks
- **THEN** Problems clears B independently and the next fully accepted publication silently removes both groups from current history
- **AND** repeated results stay quiet and reopening unchanged B reports each current count once without a recovery entry

#### Scenario: Discovery still reaches a closed file

- **WHEN** A still imports B after its last tab closes, B's missing import persists and its template is no longer checked
- **THEN** discovery retains the unchanged gap and template history drops the departed gap without either group emitting a summary
- **AND** reopening B restores the template count without duplicating discovery output
- **AND** resolving the import under observation reports `count: 0, recovered: true` once for discovery and subsequently repairing the observed template does the same once for analysis

#### Scenario: Two consumers share a code

- **WHEN** A and B each contribute one issue to the same group and only B leaves that check
- **THEN** Output reports the change from two to one once with no recovery, preserving A's remaining gap
- **AND** reopening unchanged B restores two once without recovery
- **AND** the same behavior applies independently to discovery and template groups

#### Scenario: Scope and repairs change together

- **WHEN** one accepted publication repairs A's gap and drops B from observation for the same previously nonempty group
- **THEN** the group disappears silently
- **AND** if instead only an unaffected C leaves observation while A and B are checked and clear, the zero count reports recovery once

#### Scenario: A dependency disappears while tabs stay open

- **WHEN** an edit removes the last import path from A to C and C had the only unresolved import
- **THEN** discovery drops the group silently even if C remains in the TypeScript program
- **AND** subsequent publications with no observed issues do not announce a delayed repair

### Requirement: Coverage history belongs to accepted project results

The host SHALL update coverage history only after accepting the entire project publication, including every document version in that publication. Scheduled and interactive publications SHALL compare against the last fully accepted coverage for the same resident project and server connection. Ordinary session replacement SHALL preserve this history. Eviction, project disposal and server replacement SHALL clear it.

#### Scenario: One document fails the version check

- **WHEN** a project has accepted coverage gaps and the next publication passes the version check for one document but fails it for another
- **THEN** the host emits no coverage change or recovery and preserves both discovery and template history for the entire project
- **AND** the next fully accepted publication compares with the last fully accepted one, even for the document that passed the check

#### Scenario: A rejected publication has different or empty coverage

- **WHEN** the last fully accepted publication reports a missing import and a template gap and the host rejects a publication with a different set of issues or no issues at all
- **THEN** neither rejected result changes history or emits a coverage entry
- **AND** accepting the original gaps again stays quiet and the first fully accepted clean publication covering those same owners reports each recovery once

#### Scenario: Rejected results cannot hide a change

- **WHEN** a cancelled, stale or failed run or a rejected document publication intervenes between two accepted results with identical gaps
- **THEN** the intervening work produces no coverage transition and the second accepted result stays quiet
- **AND** an accepted refresh after interactive enrichment reports any real transition against that same history

#### Scenario: Independent projects and server restart

- **WHEN** two projects report identical gaps and only one recovers
- **THEN** both initial summaries appear and only the repaired project reports recovery
- **AND** after eviction and recreation or server restart the next incomplete result for each recreated project appears as a first occurrence

#### Scenario: A smaller publication is never fully accepted

- **WHEN** a cancelled, rejected, superseded or partially displayed publication would have removed an affected consumer from either check
- **THEN** neither the counts nor the observed owners in either history change and no coverage transition appears
- **AND** a fully accepted interactive or scheduled publication with the original issues stays quiet
- **AND** a subsequent fully accepted reduction updates that same history even when it produces no summary

## ADDED Requirements

### Requirement: Ownership of observed coverage gaps

The host SHALL check previous unresolved imports against the committed set of observed importers. For template gaps it SHALL use the owning consumer of each accepted template result. If an entire group disappears and any previous owner cannot be confirmed under observation, the host SHALL remove the group from accepted history without a coverage entry at any level. Only current evidence may appear in detailed logs.

#### Scenario: A template issue refers to a different file

- **WHEN** a gap in B's template result refers to another file that remains open and B leaves template analysis
- **THEN** that other file cannot establish recovery for B
- **AND** normal Output includes no new paths, ranges or specifiers and verbose details exclude the departed gap

#### Scenario: Import coverage cannot be established

- **WHEN** the last unresolved import disappears and the accepted result lacks reliable evidence that its importer was checked
- **THEN** the host drops that group silently without claiming recovery

#### Scenario: Resident lifetime ends

- **WHEN** the last project input closes, the project is evicted or the server restarts
- **THEN** disposal emits no coverage transition and drops the project's observed owners with its summaries
- **AND** the next resident starts with independent history even when native identifiers repeat
