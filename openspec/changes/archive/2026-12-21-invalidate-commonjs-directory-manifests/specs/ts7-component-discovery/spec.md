## MODIFIED Requirements

### Requirement: Incremental module graph

The successor module graph SHALL retain unchanged per-file resolution edges and provenance, re-resolve changed importers and newly reachable modules, and exclude unreachable modules. Collection SHALL include every module new to the successor graph. Host-side graph reuse MUST NOT be presented as a guarantee that the TypeScript 7 program update itself is O(change).

#### Scenario: Newly reachable side-effect import

- **WHEN** an overlay adds a side-effect import of an existing but previously unreachable component module
- **THEN** the successor graph includes the new module and returns its registered component without requiring a re-export

#### Scenario: Unchanged importer

- **WHEN** all dependencies of an importer previously resolved to files and an overlay changes neither the importer nor its resolution inputs
- **THEN** the successor reuses the unchanged importer's resolution edges and does not resolve its module specifiers again

#### Scenario: Import removal prunes the graph

- **WHEN** an overlay removes the last reachable import of a component module
- **THEN** the successor excludes that module and its component unless another root or import still reaches it

### Requirement: Resolution input invalidation

External dependency edges SHALL record package manifests used during resolution. Relative CommonJS directory imports SHALL account for a possible package.json even when the file is absent. After any non-empty overlay update, unresolved dependencies SHALL be retried. An importer SHALL also be re-resolved when a recorded resolution input changes, even if its source text is unchanged.

#### Scenario: Missing import target is created

- **WHEN** an overlay creates the target of a previously unresolved import without editing the importer
- **THEN** the successor retries resolution, collects the newly reachable component, and removes the stale unresolved-module issue

#### Scenario: Package manifest changes

- **WHEN** an overlay changes a package manifest used by an unchanged importer
- **THEN** the successor re-resolves that importer and replaces the old target and component with the newly resolved target

#### Scenario: An overlay introduces a relative directory manifest

- **WHEN** an unchanged CommonJS consumer resolves require('./lib') through lib/index.js and an overlay adds lib/package.json with main pointing at ./other.js
- **THEN** eager and scoped lazy discovery resolve the new module, expose its registration and remove the previous registration unless another root or import still reaches it
- **AND** replacing and removing the overlay follow current resolution, including a return to the index fallback
- **AND** affected semantics and inherited documentation agree with fresh discovery, unrelated records retain identity, and previous views remain unchanged

#### Scenario: NodeNext ESM keeps directory import semantics

- **WHEN** a NodeNext ESM consumer imports the same relative directory before and after the manifest overlay
- **THEN** discovery does not introduce a CommonJS fallback and preserves unresolved import coverage

#### Scenario: An unchanged class has another registration site

- **WHEN** a manifest redirects registration of the same independently reachable class to a different tag or removes its final registration
- **THEN** both eager and enriched lazy results match fresh discovery for the current tag and registration evidence even when the class identifier stays the same
