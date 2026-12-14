# vscode-lit-analysis Specification

## Purpose

Provides current Lit template diagnostics and property language features in VS Code through shared analyzer results and the active native-preview server.

## Requirements

### Requirement: Lit diagnostics in the Problems view

The extension SHALL publish core errors for eligible tracked project sources in its own diagnostic collection. It SHALL preserve the source URI, UTF-16 range, severity, rule ID and message. It SHALL replace each accepted set, clear obsolete entries, and surface incomplete coverage separately in Output without inventing errors.

#### Scenario: The invalid count binding appears in Problems

- **WHEN** the editor opens the saved `incompatible-type-binding.ts` in the configured legacy fixture
- **THEN** the extension reports exactly one `no-incompatible-type-binding` error on `count` on line 6, spanning VS Code positions (5, 3) to (5, 8), with the message `Type '"bad"' is not assignable to 'number'.`
- **AND** the numeric binding on line 4 has no error

#### Scenario: Mixed results and source coordinates

- **WHEN** a tracked template includes a failing property, boolean or event binding, unsupported markup, CRLF and an astral character before a finding
- **THEN** every core error appears once at the original name range and coverage issues are distinguishable in Output
- **AND** a missing issue range produces no invented location

#### Scenario: Diagnostics expire

- **WHEN** the last tracked tab closes, an accepted result becomes stale, a project is evicted or a new analysis returns no errors
- **THEN** the extension removes its obsolete findings without clearing other extensions' diagnostics
- **AND** a later completion of the old run cannot restore them

#### Scenario: Imported component is outside the input set

- **WHEN** the consumer uses a component from a dependency, a declaration file or an untracked source
- **THEN** its public API can supply checks and definitions without publishing template diagnostics for that file

### Requirement: Property language features

For tracked project sources the extension SHALL expose completion, hover and definition from current core property results. It SHALL preserve case, source positions and canonical target evidence. It MUST NOT supply speculative results for unrelated positions, cancelled requests, stale state or unavailable evidence.

#### Scenario: Complete an unfinished property name

- **WHEN** a user invokes completion after `.co` inside an unfinished `<counter-element` start tag
- **THEN** accepting `count` replaces only the property-name prefix and leaves exactly one leading dot
- **AND** an existing binding on that element is excluded while the same binding on a different element does not suppress the candidate

#### Scenario: Hover and navigate to the property

- **WHEN** the user hovers over `count` and requests definition in the counter fixture
- **THEN** the hover covers only the property name and presents its current checker type and available documentation as untrusted content
- **AND** navigation links the name to the declaration URI and range, including the base declaration when the property is inherited

#### Scenario: No applicable result

- **WHEN** the cursor is outside a recognized binding, the tag is unresolved, static markup is uncertain or the operation loses its current version before returning
- **THEN** this extension contributes no unsupported item, hover or target and leaves other providers available

### Requirement: Recovery during template editing

The extension SHALL continue serving supported Lit analysis through unfinished or invalid template edits. It SHALL retain reliable features, report uncertainty through existing coverage reporting and discard superseded diagnostics and property results. A repaired document SHALL recover on the current project without a restart.

#### Scenario: An incomplete template becomes valid again

- **WHEN** a user breaks a previously checked binding with an incomplete expression or an uncertain static element name
- **THEN** the former error and unsupported property features disappear once the updated analysis is current, while a separate valid template remains usable
- **AND** repairing the template restores the expected diagnostics and hover at the new UTF-16 positions without reopening the file

#### Scenario: Completion beside protected text

- **WHEN** a user requests completion on an unfinished property after a style body and a multiline interpolation
- **THEN** the replacement range covers only the reliable typed prefix
- **AND** applying the completion leaves the style body, expressions, modifier and surrounding raw source unchanged

#### Scenario: Rapid edits supersede uncertain results

- **WHEN** a broken template is repaired while analysis of the previous version is pending
- **THEN** no late diagnostic, completion or hover for that version can overwrite or replace the repaired document's results
