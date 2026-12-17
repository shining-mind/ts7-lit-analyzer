# Spec Delta

## ADDED Requirements

### Requirement: Installed template language assets

The desktop VSIX SHALL contain its declared grammar assets, required third-party licenses and attribution and all runtime data needed for offline HTML documentation. Verification MUST detect missing or broken contributions independently of a successful development build.

#### Scenario: Clean installation and disconnected analysis

- **WHEN** the packaged artifact is installed in an isolated profile outside the checkout with the declared prerequisite, without the legacy Lit extension and before compatible analysis is ready
- **THEN** the installed grammar contributions produce the expected HTML, CSS and host expression scopes on positive and negative controls
- **AND** the verification distinguishes actual editor highlighting from merely finding files or reading a manifest

#### Scenario: Incomplete package

- **WHEN** the archive omits a required injection or included grammar, references a missing local asset, lacks attribution or loses required offline documentation
- **THEN** the package check fails even if the development extension can still access checkout files

### Requirement: End-to-end evidence for Lit editor features

Verification SHALL exercise actual provider results and coexistence in an isolated Extension Development Host using the pinned SDK. Shared saved-file diagnostics SHALL also be compared with the CLI from a root integration test.

#### Scenario: Commands, ranges and coexistence

- **WHEN** the suite exercises all supported completion families, typed hovers and definition links
- **THEN** it checks applied text, exact origin and target selections, literal sets independent of order, documentation safety and TypeScript expression results before and after restart
- **AND** it distinguishes Lit contributions from built-in answers and fails on duplicate results or a missing provider

#### Scenario: Accept literal choices in the real editor

- **WHEN** core and the isolated Extension Development Host exercise direct and aliased numeric and boolean unions, string and numeric enums, ordinary attributes, toggles, textual booleans and unknown inbound converters
- **THEN** the suite verifies exact offered and excluded sets and accepts the supported choices through the editor's suggestion commands
- **AND** the resulting source and converted values agree with the fixture expectations, including the distinction between presence and textual false

#### Scenario: Encoded values survive editor acceptance

- **WHEN** the suite accepts literals containing single and double quotes, backticks, `${x}`, backslashes, entity-like text and CRLF in both quote styles and a safe unquoted value containing whitespace
- **THEN** it compares the entire resulting file with independently expected source, checks cooked template segments and the HTML-decoded static value, and verifies unchanged element, attribute and expression structure
- **AND** it confirms unsafe candidates are absent, including an empty unquoted choice and a value containing NUL
- **AND** listing candidates or replaying a replacement manually cannot establish editor acceptance

#### Scenario: Equivalent diagnostics

- **WHEN** the core, CLI and Problems analyze the same saved fixture with a default warning, an error and a suppressed finding
- **THEN** normalized file, UTF-16 range, severity, rule, message and suppression agree, and an unsaved fix affects only the editor until saved
- **AND** the extension package remains independently testable without importing or invoking the CLI

### Requirement: Production editor batch and reuse measurements

The project SHALL provide repeatable comparisons of time to correct Problems for one and four open consumers through the production editor path. Separate work observations SHALL count actual checks independently of API calls, retries, starts and fully accepted publications.

#### Scenario: Compare equivalent selections

- **WHEN** the same controlled edits run on the starting revision and the candidate with one or four consumers in a clean host
- **THEN** both runs report latency to correct Problems across the entire selection, variation and per-project work for identical expected diagnostics
- **AND** the candidate demonstrates one pass per eligible file on the final generation and zero extra checks in the independent control

#### Scenario: Exercise warm queries and invalidation

- **WHEN** completion, hover and definition alternate across warm A and B before and after enrichment, a disk edit, a referenced edit and a restart
- **THEN** each transition first proves fresh Problems and provider results, then the stable query phase records zero additional template rule passes
- **AND** cancellation and deliberately late answers cannot replace newer results

### Requirement: Packaged documentation navigation

The installed extension SHALL expose the same JSDoc navigation as the development host.

#### Scenario: A component has no field for its documented attribute

- **WHEN** a user invokes Go to Definition on the attribute and a documented event
- **THEN** the installed provider selects the correct names inside the original JSDoc tags
