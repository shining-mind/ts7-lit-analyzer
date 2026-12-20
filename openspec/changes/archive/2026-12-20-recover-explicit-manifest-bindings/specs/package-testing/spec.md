## MODIFIED Requirements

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
