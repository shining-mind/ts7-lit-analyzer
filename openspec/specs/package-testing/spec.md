# package-testing Specification

## Purpose

Defines the initial smoke tests and independent test commands for the analyzer and CLI packages.

## Requirements

### Requirement: Analyzer package smoke tests

The analyzer tests SHALL import the package through its public exports, verify `analyzerPackageVersion` is `0.0.0`, and typecheck usage of `AnalyzerConfig`, `SourceRange`, `AnalyzerDiagnostic`, `AnalyzerCodeFix`, and `AnalyzerCodeFixAction`.

#### Scenario: Analyzer contract is consumable

- **WHEN** the analyzer package tests run after a build
- **THEN** the public import, version, and TypeScript contract checks pass

### Requirement: CLI package smoke tests

The CLI tests SHALL import the package through its public exports and run its bin with `--version`, verifying no runtime module exports, exit code 0, empty stderr, and `ts7-lit-analyzer 0.0.0` on stdout. They SHALL also exercise the built executable on project inputs independently of the legacy fixture installation.

#### Scenario: CLI interfaces are consumable

- **WHEN** the CLI package tests run after a build
- **THEN** the public module and executable checks pass

#### Scenario: Default invocation analyzes files

- **WHEN** the built executable runs with no arguments in a configured fixture with an incompatible binding outside `src`
- **THEN** it analyzes the current directory and reports the binding error with exit 1

### Requirement: Standalone CLI diagnostics

The packaging suite SHALL install the actual packed CLI and its production dependency graph in a clean standalone consumer. The installed command SHALL run from the consumer directory without workspace resolution, a pre-generated manifest or an independently installed legacy analyzer.

#### Scenario: Check installed artifacts

- **WHEN** the installed command runs with `--version` and then with a valid numeric binding in the standalone project
- **THEN** the version check succeeds and the analysis reports zero problems with exit 0 and empty stderr

#### Scenario: Execute real analysis outside the workspace

- **WHEN** the same installed command checks a string assigned to the numeric `count` property
- **THEN** it exits 1 with empty stderr and reports `no-incompatible-type-binding` at the exact `count` range from the consumer file

### Requirement: Independent test commands

Each package SHALL provide a `test:smoke` command that builds its public artifacts before running smoke tests. Root `test` SHALL run smoke/build before parallel independent suites.

#### Scenario: Run one package suite

- **WHEN** a contributor runs `pnpm --filter <package> test:smoke`
- **THEN** current artifacts are built and only that package's smoke tests run

#### Scenario: Validate production output

- **WHEN** typechecking and building complete
- **THEN** tests are typechecked and no test files appear in `dist/`

#### Scenario: Run standard workspace tests

- **WHEN** a contributor runs root `pnpm test`
- **THEN** smoke/build completes before baseline, packaging, and VS Code e2e suites run in parallel

#### Scenario: Run a named suite

- **WHEN** a contributor runs `test:smoke`, `test:baseline`, `test:packaging`, or `test:e2e`
- **THEN** only the selected suite and its required prerequisites run; no empty `test:unit` command is required

### Requirement: Reproducible editor integration

The project SHALL provide a local real Extension Development Host suite with pinned VS Code, native-preview and TypeScript `7.1.0-beta`. It SHALL verify the running combination and actual API pipe, using isolated user data and extension directories. A missing prerequisite, incompatible runtime or unproven synchronization MUST yield an explicit failed verification and a reproducible blocker.

#### Scenario: Explicit SDK selection

- **WHEN** the suite launches with native-preview bundling a different TypeScript version
- **THEN** it selects the pinned package in the isolated profile and asserts the exact active SDK version on initialization and after restart
- **AND** a test with an older selected SDK verifies rejection and recovery independently of the pinned success case

#### Scenario: End-to-end editor behavior

- **WHEN** the named editor suite runs with the pinned combination
- **THEN** it exercises the real Problems collection, property completion, hover, definition, cross-document unsaved edits, synchronization lag, cancellation, stale responses and server restart
- **AND** standalone LSP probes, spawned sessions, mock providers or a disabled native-preview extension cannot satisfy these checks

### Requirement: Cross-package diagnostic parity

The repository SHALL own the comparison between the built CLI and the real VS Code Problems collection in a root `tests/` integration test. The extension package and its test suites MUST work without building, importing or executing the analyzer CLI or reading its output.

#### Scenario: Compare a single saved binding

- **WHEN** the root parity test runs both products against the same saved `src/incompatible-type-binding.ts` in the same configured project
- **THEN** it checks that the CLI exits with status 1 and both products report exactly one error for the same file, UTF-16 range, severity, rule ID and message
- **AND** it accounts for one-based CLI coordinates and zero-based VS Code positions
- **AND** the root editor suite includes this comparison

#### Scenario: Test the extension independently

- **WHEN** the provider or installed VSIX tests run with the extension prerequisites and no analyzer CLI build
- **THEN** they verify the expected diagnostic directly from Problems

### Requirement: Runtime-complete VSIX

The packaged desktop extension SHALL bundle its production JavaScript dependencies, including the pinned TS7 client, into one entry with only `vscode` and Node built-ins external. It SHALL preserve required license notices, declare the external native-preview extension dependency and omit the native compiler. Verification SHALL install the built VSIX into an isolated profile outside the repository and exercise the installed entry point without access to workspace package resolution.

#### Scenario: Installed artifact performs analysis

- **WHEN** the packaged extension runs with its declared external prerequisite and the selected SDK in an independent fixture
- **THEN** Problems contains exactly one `no-incompatible-type-binding` error on `count` at (5, 3)–(5, 8) with the expected message
- **AND** completion, hover and definition are available and correcting the binding clears the error
- **AND** the installation contains no external links back to the checkout and needs no development build or post-install package manager

#### Scenario: Broken deployment

- **WHEN** a runtime npm import remains external, a required license is missing, or the VSIX omits the native-preview dependency declaration
- **THEN** packaging verification fails even if the development-host tests passed

### Requirement: Reproducible registration and reference evidence

The root parity suite SHALL verify saved bindings without a manifest across both hosts. It SHALL distinguish logical cancellation from native cancellation.

#### Scenario: Independent registration forms

- **WHEN** a numeric count property is registered only by a Lit decorator, a direct global definition or an HTMLElementTagNameMap entry
- **THEN** each case has a distinct tag and reports the same single invalid binding in the real CLI and Problems with a valid numeric control
- **AND** matching file, UTF-16 range, severity, rule and message are checked against expectations

#### Scenario: Referenced source changes

- **WHEN** an app consumes a component from a referenced project
- **THEN** both hosts verify the saved binding and the editor observes the unsaved type change and revert
- **AND** cancelled and stale work cannot publish an obsolete result and subsequent queries succeed

### Requirement: Reproducible local host measurements

The local runner SHALL offer opt-in CLI and VS Code scenarios that validate results and measure user-visible work separately from instrumented observations. Reports SHALL distinguish workload, process ownership and unsupported metrics.

#### Scenario: Same CLI selection with different project scope

- **WHEN** the same file is selected in minimal and full legacy configurations
- **THEN** report fresh process time through exit and check the same expected diagnostic and status with each configuration
- **AND** report instrumented work separately for each configuration

#### Scenario: Real editor latency

- **WHEN** the pinned editor benchmark runs in isolated profiles
- **THEN** distinguish startup, first correct Problems, warm hover, definition, completion and edit to fresh results
- **AND** reject missing prerequisites or incorrect responses

#### Scenario: Comparable evidence

- **WHEN** a benchmark finishes
- **THEN** expose raw samples, environment, medians, MAD and repeated-operation p95 in machine-readable output
- **AND** report measured memory, request and payload counters with scope and label unavailable observations explicitly
- **AND** never attribute shared process memory to one project or whole-session counters to individual commands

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

### Requirement: Reproducible dependency recovery across hosts

The repository SHALL verify recovery with self-contained built dependencies, the actual CLI, a real isolated Extension Development Host and the installed VSIX. Evidence SHALL separate project membership, registry facts, diagnostics and provider results. Work measurements SHALL distinguish cold reads from stable warm requests.

#### Scenario: Positive and negative package controls

- **WHEN** a linked package and an installed equivalent expose an unregistered base, a direct subclass, a constructor intersection and a renamed re-export
- **THEN** tests cover declaration-only, explicit JSDoc, complete and partial manifests, compiled JS and contradictory artifacts
- **AND** they verify exact attribute names, omitted names, value choices, documentation, definition selections and CLI to Problems parity
- **AND** the installed extension can recover a supported alias without running dependency code

#### Scenario: Repeated consumers share verified evidence

- **WHEN** one and four consumers alternate warm hover, completion and definition after the same stable enrichment
- **THEN** instrumented checks record no additional supplemental file reads, parsing, template rule passes or dependency projects
- **AND** the first request after a changed artifact refreshes affected evidence before returning a current result
- **AND** comparison reports include project counts, reads, bytes, cold and warm timings and rejected stale work

#### Scenario: Regression matrix for evidence precedence

- **WHEN** a built package keeps byte-identical declarations with a field-linked `@attr appearance` and an independent standalone documented attribute while JS renames the field binding
- **THEN** tests cover both alias lookup orders, eager and lazy views, fresh and refreshed discovery, CLI reports and real host commands
- **AND** they verify exact names, hover, F12 selections, absence of stale JSDoc links and the configured unknown-attribute outcome
- **AND** the same matrix with only CEM evidence compares no implementation, unsupported standard decorators, denied reads, contradictory JS and recovery after replacement

#### Scenario: Compiled default naming controls

- **WHEN** the same declared `readOnly` property is packaged with `@property()`, `@property({attribute: true})`, an explicit mixed-case alias or no reactive evidence in separate cases
- **THEN** the tests verify exact binding lookup and completion in eager and lazy modes, retained declaration spelling and type, and no inferred attribute in the last case

#### Scenario: Recovery shares a bounded checker run

- **WHEN** one or four consumers analyze a built package and query it repeatedly
- **THEN** instrumentation counts actual TS7 Program creation and release separately from consumer results and verifies zero additional warm builds
- **AND** a provider without Lit can use recovery without a dependency on concrete strategies

#### Scenario: Derived-only and mixed dependency controls

- **WHEN** a derived component inherits a public field from an unregistered base through an exported subpath
- **THEN** CLI and real editor checks use just the derived import, confirm the applicable binding and missing conversion handling, and check editor completion, hover and exact F12 selection in the base
- **AND** tests compare absent, opaque, malformed, denied and supported JS, mismatched source paths among valid records, verified rename and disablement, both lookup orders and changes to a nested package with a second installed copy
- **AND** map `@demo/base-kit/components/base.js` to `types: ./dist/base.d.ts` and `default: ./dist/base.js`, omit or stale the manifest superclass, and compare derived-only and direct imports of the same base in lazy and eager modes in both lookup orders for alias, provenance, coverage and F12 on `Base.variant`
- **AND** directly import a differently aliased copy from the app while the derived declaration resolves a nested copy and verify that changing just the nested JS or CEM updates only its consumers

### Requirement: Declaration map navigation across distribution layouts

The repository SHALL exercise real compiler-emitted declaration maps, linked and installed packages, and a declaration-only control. Tests SHALL distinguish canonical analyzer results, CLI findings, development host links and installed VSIX behavior. They SHALL verify actual file identities and UTF-16 spans, including fallback, and confirm that navigation keeps the consumer isolated.

#### Scenario: An independently built package has several consumers

- **WHEN** consumers use multiple dependencies, including a re-exported subclass, an unregistered base and a constructor intersection with separately emitted declarations
- **THEN** the real Extension Development Host checks mapped and fallback links, origin, full target and selection for direct and inherited uses
- **AND** tests cover relative and absolute roots, a linked package, a copied package, missing sources and declarations installed without runtime artifacts

#### Scenario: The author edits before rebuilding

- **WHEN** an external source adds a property or changes only its Lit alias without a rebuild
- **THEN** CLI selection, diagnostics, Problems, hover, completions, value choices and available binding names continue to reflect the installed package
- **AND** the additional field or alias cannot acquire a definition through the map alone
- **AND** after rebuilding, tests verify the new installed behavior even for byte-identical declarations and reject obsolete requests

#### Scenario: The packaged extension runs outside the repository

- **WHEN** an isolated installation navigates a mapped inherited field, a named documentation target and a declaration with an unusable map
- **THEN** its links match the development host and the VSIX contains required runtime code, licenses and notices without repository dependencies

#### Scenario: Navigation costs are observable independently

- **WHEN** measurements compare a declaration-only control with mapped dependencies for cold analysis and repeated F12 requests across shared consumers
- **THEN** results distinguish startup, first and repeated requests, map and source reads, bytes, parsing, native operations and project counts
- **AND** an ordinary run collects no benchmark instrumentation and a navigation request creates no extra project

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

### Requirement: Warm template typing measurement

The project SHALL measure tag and event completion after edits separately from unchanged requests in a real Native Preview Extension Development Host.

#### Scenario: Type and erase in a render method

- **WHEN** a benchmark warms a component using a packaged JS binding, a global tag map and a substitution, then types and deletes tag and event characters
- **THEN** correct completion results, cold and unchanged controls, median, p95 and variability are observable
- **AND** separate instrumentation reports index work, resolution checks, class collection, record identity, supplemental parses, source transfers by kind and client traffic
- **AND** identical series on 9ee2690 and the candidate demonstrate a repeatable reduction for both tags and events measured from edit to a correct result for the current version, excluding stale or empty answers

### Requirement: Cold discovery work controls

The repository SHALL compare heavy and small configured projects without changing selected CLI diagnostics, ranges, input count or status.

#### Scenario: One selection in projects with different dependency cost

- **WHEN** the same file is checked with and without a heavy import in a separate configured root
- **THEN** serial trials measure cold latency, source transfers, requests, bytes and materialized nodes separately from memory sampling
- **AND** repeated base and candidate trials of the 29-root one-import control show fewer transferred source trees, fewer materialized nodes and lower cold median latency while the empty-root control keeps identical selection, diagnostic location, file count and exit code
- **AND** checker-backed regression tests compare indexing and invalidation with the full traversal

#### Scenario: Editor controls use the real project

- **WHEN** a user opens A then B and edits A in a real Extension Development Host
- **THEN** a registration in an unopened module remains available and measurements distinguish the first index, successor work and transfers
- **AND** project references, unsaved edits, stale rejection and current diagnostics remain covered

### Requirement: Library transfer regression controls

The real editor driver SHALL separate ordinary latency and instrumented work in the A, A+B, edit A sequence.

#### Scenario: Compare resident refresh costs

- **WHEN** serial trials on equivalent setups open A, open B and edit A
- **THEN** they distinguish total and distinct standard library transfers, duplicates, materialized library nodes and binary payload bytes per step from client requests, total traffic, materialized nodes, shared RSS and registry reuse
- **AND** B shows repeatable reductions in duplicates, received bytes and median latency without shifting preload to A or repeated work to the edit, with separate comparisons of A, edit and shared host memory

#### Scenario: The checker can still request DOM and iteration types

- **WHEN** a separate functional fixture uses an ordinary DOM property, Element.textContent with different read and write types, and an iterable binding across a refresh
- **THEN** current diagnostics and provider results agree with the canonical checker and on-demand reads remain available
- **AND** under strict null checks the textContent setter accepts null and rejects a number while hover reports the string read type
- **AND** results after a server restart agree with fresh admission

### Requirement: Independent project responsiveness in VS Code

The Extension Development Host SHALL verify progress and validity using two independent configured projects on a real connection.

#### Scenario: B responds before A drains

- **WHEN** a real hover result in A is withheld after native completion and its token is cancelled
- **THEN** a current hover and completion and a fresh scheduled diagnostic for B are verified before releasing A
- **AND** the driver reports first response and completion latency and peak live sessions separately from the ordinary editor measurements and the controlled hold

#### Scenario: Concurrent use of the shared client

- **WHEN** a canonical read on A overlaps an independent snapshot acquisition and query for B on the supported client
- **THEN** each result belongs to the expected project and releasing B's temporary snapshot leaves A usable
- **AND** the controlled provider case separately verifies cancellation before release, a finite baseline hold, and a fresh B diagnostic after an onType edit without another provider or an idle flush
