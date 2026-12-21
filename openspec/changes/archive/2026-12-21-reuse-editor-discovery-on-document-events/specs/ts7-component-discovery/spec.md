## ADDED Requirements

### Requirement: Bounded discovery on observed editor edits

When a continuously observed editor supplies a local document change on the exact preceding lease, discovery SHALL validate that change against its canonical successor. For a proven template-only change it SHALL reuse unchanged resolution edges, registrations and dependency metadata without checking every source, resolving unchanged imports or recollecting unrelated classes. It SHALL preserve isolated checker ownership, UTF-16 evidence and lazy semantics.

#### Scenario: An enriched owner contains the edited method

- **WHEN** a resident application component with reactive metadata and a global tag map receives a static edit in its rendered tag, event or property name
- **THEN** discovery neither requests source metadata per project file nor resolves the project's unchanged imports nor traverses all framework sources and consumer exports again
- **AND** unchanged dependency records retain identity, moved declarations, configuration and documentation have correct current ranges and results match fresh discovery
- **AND** current types come from the new checker and the prior view remains unchanged

#### Scenario: Local evidence is unavailable or superseded

- **WHEN** a change can alter declarations, registration, import targets, another source, package artifacts, roots, options or the current lease, or the host lacks continuous observation
- **THEN** discovery reconciles the uncertain inputs using the canonical program and does not infer a local edit from file paths, versions or the server project identifier
- **AND** normal server refresh, eager and lazy overlays, CLI selection and checker behavior remain independent of editor-only evidence

#### Scenario: Nested static names and simple binding removal

- **WHEN** a recognized nested template receives a static edit or a user removes a simple property read interpolation from a method's returned template with a verified fixed tag result
- **THEN** the successor agrees with fresh discovery and keeps unchanged dependency facts without a new import or registration pass
- **AND** ambiguity, a changed invocation or registration, a changed declaration or an uncertain tag signature cannot authorize that reuse

#### Scenario: Long-running typing does not retain private queries

- **WHEN** a template session checks and completes the same fields through many editor revisions
- **THEN** the work of transferring member references does not grow with past internal operations
- **AND** explicitly returned public references for unchanged members retain their existing lazy successor behavior

#### Scenario: An edit demands a new indexed receiver

- **WHEN** a local name edit requires the first semantic collection of another component after the project has collected framework facts and export aliases
- **THEN** only the requested class needs collection and new type queries use the current checker without rescanning unrelated modules, exports or registrations
- **AND** applicable aliases, inheritance and package provenance agree with fresh discovery even after later edits change the scope or graph

#### Scenario: The importing package owns the route

- **WHEN** a package changes a self-reference in `exports` or an internal name in `imports` and the old and new targets remain members behind another distribution manifest
- **THEN** the observed routing inputs include the importing package and nearer candidates, and a known stale resolution cannot authorize the next generation
- **AND** fresh resolution only vetoes an inconsistent program and never supplies types, declarations or alternate results

#### Scenario: An existing substitution changes in a standalone or nested template

- **WHEN** an observed edit changes a simple literal or property read inside a standalone tag expression or a tag returned directly by a callback, with an unchanged, non-generic, fixed tag result
- **THEN** discovery validates the changed source with its new checker and reuses the unchanged registration, resolution and component facts
- **AND** an edit affecting an enclosing event declaration, a callable expression, export or ambiguous signature receives ordinary reconciliation
