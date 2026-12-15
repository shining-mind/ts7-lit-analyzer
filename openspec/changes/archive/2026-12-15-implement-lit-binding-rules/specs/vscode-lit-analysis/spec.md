# Spec Delta

## MODIFIED Requirements

### Requirement: Lit diagnostics in the Problems view

The extension SHALL publish core errors and warnings for eligible tracked project sources in its own diagnostic collection. It SHALL preserve the source URI, UTF-16 range, severity, rule ID and message. It SHALL replace each accepted set, clear obsolete entries, and surface incomplete coverage separately in Output without inventing errors.

#### Scenario: The invalid count binding appears in Problems

- **WHEN** the editor opens the saved `incompatible-type-binding.ts` in the configured legacy fixture
- **THEN** the extension reports exactly one `no-incompatible-type-binding` error on `count` on line 6, spanning VS Code positions (5, 3) to (5, 8), with the message `Type '"bad"' is not assignable to 'number'.`
- **AND** the numeric binding on line 4 has no error

#### Scenario: Mixed results and source coordinates

- **WHEN** a tracked template includes a failing property, boolean or event binding, unsupported markup, CRLF and an astral character before a finding
- **THEN** every core error and warning appears once at the original name range and coverage issues are distinguishable in Output
- **AND** a missing issue range produces no invented location

#### Scenario: Diagnostics expire

- **WHEN** the last tracked tab closes, an accepted result becomes stale, a project is evicted or a new analysis returns no diagnostics
- **THEN** the extension removes its obsolete findings without clearing other extensions' diagnostics
- **AND** a later completion of the old run cannot restore them

#### Scenario: Imported component is outside the input set

- **WHEN** the consumer uses a component from a dependency, a declaration file or an untracked source
- **THEN** its public API can supply checks and definitions without publishing template diagnostics for that file

#### Scenario: Warning and subsequent repair in the real host

- **WHEN** a tracked file has a default warning and an independent type error
- **THEN** Problems shows one Warning and one Error with the same rule IDs, messages and source ranges as the default CLI and core, and incomplete coverage remains separate
- **AND** an unsaved repair of only the warning removes it, retains the error and cannot be undone by a late response

#### Scenario: Suppressed binding retains features

- **WHEN** an HTML ignore comment suppresses a binding on a known component
- **THEN** its diagnostic disappears, property features remain available and an unsuppressed sibling still reports its own error
