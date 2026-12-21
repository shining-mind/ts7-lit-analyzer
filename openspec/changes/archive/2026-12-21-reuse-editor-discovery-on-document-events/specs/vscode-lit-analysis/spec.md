## ADDED Requirements

### Requirement: Current binding suggestions during rapid typing

In recognized HTML, VS Code SHALL offer current automatic binding suggestions when typing a name after whitespace or a modifier with automatic trigger characters enabled. It MUST verify the current kind and replacement range before showing a retried list.

#### Scenario: An attribute after indentation

- **WHEN** a user types a prefix of a confirmed component attribute on a new indented line in its start tag without pressing a manual completion shortcut
- **THEN** the matching attribute can be accepted with one replacement of the prefix and all surrounding text intact
- **AND** this also works when typing advances faster than the preceding space trigger

#### Scenario: A binding prefix overtakes its trigger

- **WHEN** a user types the first letters of a property, toggle or event while the request for its modifier is pending
- **THEN** a current list supports accepting the requested binding, preserving the existing modifier exactly once
- **AND** irrelevant completions, such as a plain attribute inside an expression or a duplicate binding already assigned elsewhere on that element, are excluded

#### Scenario: A retry loses its context

- **WHEN** the caret leaves the prefix, the editor changes, a request becomes stale, the edit is deferred, or automatic trigger suggestions are disabled
- **THEN** the extension does not open a late list for that prefix or change the text
- **AND** an eligible explicit request still works with automatic triggers disabled

#### Scenario: An unrelated change is waiting for reconciliation

- **WHEN** a recognized start tag was available before another edit required a full project refresh, and the user immediately starts an attribute after existing whitespace
- **THEN** the preceding template location may schedule a request, even while the old answers are invalid
- **AND** only a current, fully checked answer can trigger the list after reconciliation

#### Scenario: A binding contains additional name characters

- **WHEN** a growing prefix includes an underscore, an internal dot or a supported Unicode letter
- **THEN** the editor uses the same name characters as core and preserves any leading modifier during insertion
- **AND** a valid list for one version cannot replace the final list after further typing
