## ADDED Requirements

### Requirement: Conservative cold registration indexing

Lazy discovery SHALL avoid transferring full syntax for proven declaration leaves during project-wide indexing while retaining the complete canonical program, module identity, edge closure, provenance and checker access. A file name, size, extension or disk reread alone MUST NOT be sufficient evidence.

#### Scenario: An unselected root imports large declarations

- **WHEN** a configured project contains a large independent declaration namespace with no discovery contributions or outgoing imports
- **THEN** the host can avoid its AST for graph construction and registration scans when it supplies the exact validated contents to the same TS7 program
- **AND** the declaration remains usable by the checker for the selected consumer and on-demand semantic queries

#### Scenario: Unopened registration and uncertain syntax

- **WHEN** an unselected module supplies a decorator, definition, global tag map, declaration evidence, dependency re-export, or an import that could reach one
- **THEN** discovery retains the same indexed registrations, issues, package and declaration targets as the complete scan
- **AND** uncertain syntax, unavailable input identity or a possible contribution falls back to ordinary discovery

#### Scenario: Changes and supplied projects

- **WHEN** an overlay changes or restores a candidate, a reference redirects it or a supplied server project contains unsaved text
- **THEN** only evidence valid for that build is used and the next committed view agrees with fresh discovery
- **AND** cancelled or superseded work leaves the published generation intact, and no supplemental program or scope reduction is used for screening

#### Scenario: An independent registration survives screening and enrichment

- **WHEN** a selected consumer has no import path to a separate registering root with a re-export, and another dependency is an inert declaration
- **THEN** the lazy index and enriched members agree with unscreened discovery before and after an overlay introduces an import type and tag map into the declaration and is removed
- **AND** resolution gaps, checker authority, package provenance, overlay reporting and stale reference behavior remain unchanged
