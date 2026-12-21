## MODIFIED Requirements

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

#### Scenario: Compiler output has only block mappings for documentation

- **WHEN** the installed extension and the development host navigate an inherited documented event using an unmodified compiler-emitted declaration map
- **THEN** both select the verified original tag name and preserve its template origin
- **AND** regression tests verify fallback on invalid block or owner evidence and preserve existing exact name links
