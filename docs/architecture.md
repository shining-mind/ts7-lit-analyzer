# Design: Lit tooling for TypeScript 7

Status: proposal. None of the implementation or compatibility described here is assumed to exist yet.

## Goal and scope

Build a TypeScript 7-first analysis stack for Lit templates, with a shared core for a CLI, VS Code and a documented indexing API. The first full release aims for the applicable user-facing behavior of `lit-analyzer`, `ts-lit-plugin` and `lit-plugin`: all 23 declared rule IDs and the editor capabilities listed below must have an explicit verified status. Deliberate corrections to legacy behavior are permitted when backed by TypeScript and Lit semantics and regression tests; priority labels do not turn a deferred in-scope capability into parity.

The initial target is Lit in TypeScript projects, including their source, declaration and JavaScript-only dependencies. Standalone JS projects, complete framework-specific discovery beyond Lit, and a browser analysis host are outside this release. The system statically analyzes code, including unsaved buffers, and never runs user code for discovery.

## Architecture

```text
CLI host ───────────┐
                    ├─ shared analyzer-core ─ TS7 project/session + embedded cem-analyzer-ts7
VS Code host ───────┘       │
                    templates, registry, rules, language services
```

Package names are provisional:

```text
packages/
  analyzer-core/     # core contracts, templates, registry, rules and features
  cem-analyzer-ts7/  # standalone CEM-based TS7 component discovery
  analyzer-cli/      # CLI, configuration, output and exit codes
  vscode-extension/   # extension, providers, grammars and editor tests
fixtures/            # self-contained parity and packaging fixtures
 docs/               # design, compatibility and development documentation
```

For spawned analysis the core creates a TS7 client for each registry session and supplies a `ProjectContext` to `createEmbeddedDiscovery` through the engine's `./embedded` export. The engine requests program roots during module and index expansion. The owner coordinates overlays, mutation ordering, publication, timing, snapshot retention and shutdown. It commits the final context and discovery result together before asynchronous retirement. The registry indexes that evidence synchronously on first access, including during retirement. Only the owner closes the client.

The [server entry point](../packages/analyzer-core/src/server/connection.ts) owns one client per TS7 API pipe. A Node.js host can attach before opening a file. It asks the canonical snapshot for each file's default project and rechecks the association when opening the scope. Each server-backed project owns its snapshot lease, registry and template session. Embedded discovery traverses the supplied program using TS7's resolved modules. A resident project can replace its lease and consumer scope on the registry mutation queue. Each refresh obtains a canonical snapshot with the live predecessor as a response cache base. Ordinary reconciliation checks project membership, compiler options, project references, source metadata and contents, then verifies import targets separately. The response cache alone cannot establish that an input is unchanged.

### Continuous editor observation

The editor keeps three facts separate. A model change identifies a file whose contents need verification. A canonical program establishes the current inputs. A completed consumer batch establishes what can be published. These can advance at different times.

1. The host accumulates changed document lifetimes and previous texts against the committed program. A project subscription keeps the pre-event physical paths of sources, links, configuration, resolution and installed metadata. The next candidate acquires its own observations before checking concurrent contributor changes. The live subscription remains valid through replacement. Opening or closing a tab, a disk change, an SDK restart or a different owner can require reconciliation.
2. On a continuous update, discovery checks the base snapshot, configuration, scope, membership and changed inputs against TS7. It compares importer uses including resolution modes. Unchanged edges can survive a new lease. Changed imports update reachability and provenance on both graphs and the manifest paths that can redirect them. Reference-only files can affect global types and resolution without becoming component roots.
3. Strategy-specific checks distinguish a neutral method body from declarations, registration calls and metadata writes. A local change moves verified evidence with the text. A semantic change follows the affected origins, registrations, export aliases, inheritance and global dependencies, including what was removed. The engine revisits affected candidates in program order. A global effect or uncertain input can require a wider check. Only explicitly verified facts and reference origins can cross the boundary. All type queries use the current checker.
4. The resident adopts the new subscription when the program is admitted. The scheduler carries outstanding rule checks across cancellation. A changed input set or shared semantic effect requires the full affected consumer batch even if the next edit alone looks local. Matching text on a save can preserve a completed result only when no other consumer work remains.

Additional directory subscriptions can exist for one manifest or directory link. Each resident checks whether an unfamiliar source in such a directory can affect its program. Evidence includes compiler root selection, links, direct and reference-only lookups, installed packages and higher priority candidates. Only a verified directory alias can project notifications to siblings. If a relevant event arrives ahead of the language server, discovery can veto the stale lease and retry. The native program remains authoritative.

The watch index shares a package search between importers in the same directory until the last use disappears. Disk reconciliation rebuilds this evidence. Debug output separates the filesystem probes for these searches from the compiler's resolution requests.

The host reports per-request and per-analysis work at debug level. An asynchronous operation owns its counters, including when a pending binding callback joins the active batch. See [the trace guide](editor-acceptance.md#read-one-edit-in-output) for timing boundaries and the [editor invalidation decisions](research/2026-12-21-editor-invalidation-decisions.md) for experiments and trade-offs.

### Restoring editor documents

A restored tab can exist before VS Code loads its text model. The host tracks tab identity and supported live documents separately. Opening a clean dormant document on behalf of the analyzer would start TS7 projects the user has not visited. The host waits for a model, activation or dirty state, continues to handle visible splits and keeps one lifetime per live URI. The native connection can resume when a tab or model arrives.

A markup request received while native initialization or the first project check is underway can wait for that work. The wait is bounded and scoped to the same connection, document version and owner. Other restored inputs can supersede an acquisition without invalidating the original document. A current request can advance an eligible typing check. Cancellation, disposal, stale versions and deferred save-only edits do not authorize a response. Ordinary eligibility and snapshot guards still run after the wait.

### Project rule configuration

Both hosts read the `ts7-lit-analyzer` entry as data through the core's JSONC reader and rule normalizer. The CLI supplies local files, report protection, CLI flags and its own error policy. In the editor, only the current TS7 program's configuration files can supply rule settings. Resolution includes the relevant package exports, missing candidates and physical aliases. A new observation checks saved text and seals file identities after subscribing. When the project service retains old analyzer options, the SDK must independently confirm the new saved JSONC. The remaining compiler inputs and effective unrelated plugin entries must still agree. Other differences require synchronization. Continuous observation allows ordinary edits and features to reuse verified configuration.

The server selects the rule policy inside the same lease as template analysis. The profile becomes a reuse baseline only after the whole publication is accepted. A changed policy requires refreshed findings for all open consumers of its project. Malformed rules select defaults with a project-scoped warning. Editor preferences and CLI-only configuration stay with their respective hosts.

### Reconciliation and publication

During ordinary reconciliation discovery recomputes reachability and provenance while retaining verified dependency edges. It reuses the project registration index on a scope change or a proven standalone template edit. Changes to other discovery inputs may require a full index pass. Changed declarations, dependencies and registration evidence invalidate affected records. Global or uncertain inputs can require fresh discovery. Only explicitly retained member origins resolve lazily through the new checker. Neither checker objects nor expression handles transfer across leases. Preparation checks the host's source expectations before graph work. Discovery then verifies whether any missing expectation became a required source. A synchronized successor commits before the old lease retires once its readers finish.

Core never creates a replacement compiler program or writes to the server's buffers. Project disposal drains local work. Normal shutdown drains pending opens before closing the client. A disconnected pipe requires closing the client first to unblock pending reads. A new server can connect while cleanup finishes. The beta API lacks a disconnect notification. Core observes the Node client socket created within its handshake's async context and exposes closure as an abort signal. The extension owns the retry policy and rejects stale work even when a native request never returns. The external host owns the server. In the VS Code integration, native-preview runs it and our extension checks that an open file has a default project before reporting readiness.

The extension routes open tabs through the server's default projects. It checks canonical program text against tracked documents and restored files before publication. Each project uses a single final registry generation across its consumers. After admission the current batch can return binding names for an available receiver before unrelated enrichment or rules finish, including when several consumers need checking. Such a response requires the current markup, generation, owner and live document versions. It cannot authorize diagnostics, other providers or coverage. An unchanged sibling can retain its Problems or have them restored after validation. If enrichment changes the registry, the batch checks all selected consumers before publication. VS Code providers translate core results and reject replies from superseded sessions. The [compatibility probe and provider tests](research/2026-12-13-native-preview.md) cover the direct connection and the activated development extension separately.

The engine's root entry point `createDiscoverySession` creates and disposes its own context. Either owner can use explicit roots or a consumer project and can collect eagerly or lazily. The editor host owns open files, scheduling, routing and residency.

### Component collection and snapshot queries

After module graph expansion, `SnapshotFactory` constructs one set of collaborators for the final TS7 program. Each uses the same checker and semantic handle store.

- `ComponentCollector` builds ordered component records, member metadata and issues. Framework strategies supply recognition and public API evidence.
- `MemberTypeResolver` resolves member read and write types on demand and materializes deferred metadata.
- `SnapshotSemantics` owns the handle store, expression range index, type lookup, display text and checker-backed assignability. Queries can resolve expressions before component enrichment. The service has no CEM or framework dependency.

The session captures the active snapshot for each query. `SnapshotRetention` counts readers independently of the bounded history. Updates publish the successor immediately and defer disposal of an evicted snapshot until its last reader finishes. Shutdown rejects new work and waits for pending reads and mutations before closing the TS7 client.

The origin of a transferable reference is the owning component, member name and role. Distinct origins can share a native type and still have different invalidation histories. Expression references expire with their snapshot. Discovery decides which records survive an update and registers callbacks for eligible references. In the successor, eager callbacks share one deferred class collection per component. Lazy callbacks share the current instance-type lookup and resolve only the requested members. Old native handles never enter the new checker.

### Template usage in the core

Discovery extracts public API evidence from registrations, declarations, framework metadata and documentation. A requested tagged-template extraction supplies neutral source spans and tag provenance. A `part` in markup or a consumer’s `::part()` selector contributes no public API evidence in this release.

The template session in `analyzer-core` selects the Lit documents and targets. `BindingContext` resolves complete expressions by source range, caches lookups for one analysis and asks the captured checker to compare them with verified member types. The internal Lit rules recognize directives, sentinels and possible static values and check boolean and listener shapes. Only serializable results reach the hosts.

A snapshot identifies the program. A generation identifies the evidence used on it. Lazy analysis and completion may adopt the current view returned by their own enrichment on the same snapshot. They must reject a replacement or a later competing refresh before publishing results. Keep the lease until all concurrent operands settle, even when one fails.

Both operands of `isTypeAssignableTo(source, target)` must belong to the same project and snapshot. Preserve incomplete results when checker evidence is unavailable. Never approximate assignability using display text. Scope caches to their snapshot, reject stale results and honor logical cancellation.

Status note: the `cem-analyzer-ts7` discovery engine is implemented and tested in both eager and opt-in lazy modes (scoped collection, registration index, on-demand enrichment and types, pre-filter, bounded retention, generations, inherited class-level metadata, and superclass provenance); the README status section and `openspec/specs/ts7-component-discovery` record the verified behavior. The `analyzer-core` registry foundation is implemented and tested over the engine's records (`docs/component-registry.md`). The VS Code extension uses the native-preview connection in the Extension Development Host. Its package guide documents configuration, scheduling, project routing, session residency, and diagnostics (`packages/vscode-extension/README.md`). The core supports [focused Lit template analysis](../openspec/specs/lit-template-analysis/spec.md). The TS7 program stays project-wide. Logical cancellation does not terminate native requests. The [installed artifact test](../packages/vscode-extension/test/packaging/installed-driver.ts) exercises the same editor features outside workspace resolution.

## Development conventions and upstream readiness

The project is developed independently with a possible future contribution to `lit/lit`. Use its CONTRIBUTING.md, EditorConfig, Prettier configuration and ESLint rules as the initial reference. Use Oxlint as the planned linter, mapping the effective Lit ESLint rules, options, severities, presets and overrides rather than copying its configuration. At scaffolding time pin an upstream revision and compatible Oxlint/oxlint-tsgolint/TS7 versions, record the mapping and deviations, and verify behavior with positive and negative samples. Lit uses a legacy ESLint config, which Oxlint's flat-config migration tool cannot convert directly. Pay particular attention to import extensions, direct dependency checks, focused tests, unused variables, generic constructors, file-specific overrides and rules inherited from recommended presets. Investigate native rules, compatible JS plugins or independent checks for gaps; do not claim full parity without evidence. Oxlint JS plugins cannot implement type-aware rules. Enable the TS7-based type-aware engine where needed, validating its bundled TypeScript version against the project's selected version. Keep TS7 type checking as a separate check until equivalent coverage is demonstrated. Continue to use Prettier for formatting aligned with Lit. Run formatting, linting, type checking and relevant tests in CI.

Follow Lit's guidance for readable, descriptive code and comments explaining why. Use strict types, prefer `unknown` to `any`, use explicit `.js` extensions for relative imports, and avoid TypeScript-only runtime constructs such as enums, namespaces and parameter properties. Target `esnext` where compatible with the runtime and editor hosts; document any host-specific exceptions. Follow Lit's private-property naming and minification conventions where applicable, rather than assuming every convention applies to an unminified Node or editor host.

Use pnpm 12 and pnpm workspaces for this repository, pinning an exact available version and a compatible Node version. Verify availability and compatibility when bootstrapping; do not assume a particular pnpm 12 release exists. Keep pnpm-specific workspace and lockfile machinery at the repository boundary, and test packed packages with real consumers. A future integration into Lit would require adapting workspace dependency specifiers, lockfile, build and release scripts, test wiring and CI to the upstream repository. Replacing the package manager alone does not establish portability; rehearse integration against the then-current Lit setup before proposing a contribution.

The planned repository license is BSD-3-Clause, matching Lit; confirm the copyright holder and rights to contribute before adding the license. Respect licenses and notices for copied files. Lit requires DCO sign-off on submitted commits and changesets for PRs; establish contribution provenance from the start and meet those requirements when submitting upstream. Whether to require DCO or changesets in this standalone repository is a separate maintainer decision. Discuss proposed integration and package boundaries with Lit maintainers before preparing an upstream PR.

The editor must share a compatible TS7 session or prove an equivalent synchronized approach. Pin compatible versions of the runtime, editor extension and VS Code. The unstable API and middleware capabilities, snapshots and access to target types require executable proof. Content mappers are not the analysis mechanism for HTML inside ordinary TypeScript files. A separate CLI check is required; ordinary `tsc` does not automatically include analyzer diagnostics.

### Templates

Extract HTML and CSS virtual documents with bidirectional source maps. Resolve Lit tags by symbol/import, including aliases, namespace imports and re-exports, while retaining explicitly configured tags. Model template parts separately from component discovery. Preserve source ranges and edits for incomplete input, CRLF, Unicode, escapes, multiple interpolations and nested templates. Reuse appropriate HTML/CSS language services and grammars with license compliance and attribution.

### Component registry

Discover standard `customElements.define` and `HTMLElementTagNameMap` registrations and Lit decorators/reactive configuration through adapters. Track project, package and declaration identity, registrations, properties and attributes, events, slots, CSS metadata, provenance, coverage and invalidation dependencies. The registry is a thin model, not a replacement checker. It includes discoverable components in the project and included dependencies, not arbitrary unreferenced packages. Completion and checking must not depend on an import in the current file; missing-import analysis is a separate configurable rule and cannot prove runtime registration.

Support aliases, re-exports, declarations, inheritance, generic mixins and JavaScript/JSDoc dependencies. Keep declared property types separate from Lit converter/type options so that a `String` option cannot widen a declared literal union. Invalidate dependent records on edits, changed registrations, dependencies and configuration, including unsaved changes. Do not mix handles between projects or snapshots.

### Optional manifests

A Custom Elements Manifest may supply candidates and metadata; source discovery and checking work without one. Resolve references through package exports and TS7. `type.text` is documentation, not a checker type. Current source facts override stale conflicting metadata; inaccessible source is not proof of deletion. Manifest-only entries provide limited hints and make incomplete type checking visible. Never skip source scanning merely because a manifest exists: a separate coverage, fingerprint and invalidation contract and measurements are prerequisites.

The project does not depend on `@lit-labs/analyzer` or its API; comparison with it can inform requirements. Manifest reading is independent of the generator.

### Binding semantics and outputs

Use the real source and target types for property, attribute, boolean, event, content and element bindings. Cover nullable and union types, generics, converters, `nothing`, `noChange`, built-in and user directives. Unknown or unavailable types must not appear as successful checks. Constructing or obtaining target types for HTML metadata, including literal unions, is a specific proof-of-concept question. Do not promise callback contextual inference solely from event metadata.

The shared result model supplies diagnostics, ranges, completion, hover, definition and edits to both hosts. The CLI supports project selection, globs, severity and suppression, output formats, exit codes and explicit reporting of incomplete analysis. The VS Code host also targets code actions, rename, auto-close, formatting, folding, CSS intelligence/colors and settings. Version edits and discard stale responses.

## Proof of concept and milestones

1. Establish a portable workspace, explicit package exports and dependencies, packaging tests and a legacy behavior fixture matrix.
2. Pin a TS7/runtime/editor combination and implement one end-to-end case without a manifest: discover a component and its `count: number` property, diagnose `.count=${'bad'}` consistently in CLI and VS Code, and return completion, hover and definition. Test a type change in another unsaved document, cancellation and a project reference. Record API gaps and baseline performance.
3. Build robust templates and component discovery, then binding rules, the CLI and editor features. Add the independent optional manifest adapter and CSS support.
4. Verify the full feature and rule matrix, document intentional differences, benchmark representative projects and publish compatibility and known-limit information.

An unavailable API or transport is a documented blocker, not proof of parity. The precise Node, pnpm 12, TypeScript, VS Code and tooling versions will be selected and pinned after feasibility checks. Package naming remains an open decision.

## Testing and packaging

The desktop extension follows the [VS Code bundling guidance](https://code.visualstudio.com/api/working-with-extensions/bundling-extension). Rolldown includes the JS client from the pinned TypeScript package, the core and discovery in a single entry. Only `vscode` and Node built-ins stay external. Native Preview is an extension dependency and owns the server process. The VSIX omits the native compiler and includes the bundled libraries’ license notices. A separate driver verifies the installed product in a clean profile.

Library and CLI tests use `node:test` and `node:assert/strict`. Node 26 runs TypeScript tests directly with type stripping, while `pnpm typecheck` checks them separately without emitting files. VS Code integration uses `@vscode/test-cli`, `@vscode/test-electron` and Mocha in a real Extension Development Host, with isolated settings and pinned dependencies. Exercise diagnostics and ranges, completion/hover/definition commands, and updates caused by another unsaved document; wait for conditions with timeouts rather than arbitrary sleeps. Verify failure exit codes and logs. Provider tests are complemented by a small visual smoke test for highlighting and displayed suggestions.

Fixtures cover source, declarations, JS-only dependencies, bindings, directives, source coordinates and missing/partial/stale/corrupt manifests. Compare the legacy baseline while testing corrections against actual semantics. Measure cold indexing, warm completion and hover percentiles, update latency, memory and IPC. Set budgets from the measured baselines. See [Performance measurements](performance.md) for the discovery and host policy controls and the [editing report](research/2026-12-21-performance-report.md) for reproducible editor workloads. The cross-host measurements and their limitations are tracked in [#26](https://github.com/shining-mind/ts7-lit-analyzer/issues/26).

Every package declares its direct dependencies and normal npm `exports`, `types`, `bin` and `files` as applicable. Build and pack all required packages; install their actual archives into a clean standalone fixture without workspace paths or private services. Verify rewritten workspace dependency specifiers and transitive resolution, CLI execution and editor packaging. This is a packaging test, not a promise that packages are already published. Check licenses and attribution before redistributing copied assets or fixtures.

## Open questions

- Which pinned TS7 and VS Code versions expose the required operations and a usable editor session?
- Can HTML metadata target types and literal unions be obtained in the same snapshot without a custom checker?
- How should JS-only dependencies be included without changing a consumer's build configuration?
- Which additional workloads and retention measurements would justify adaptive residency beyond the preliminary budgets in #26?
- What are the remaining package names (the core is settled as `analyzer-core`), public API stability policy, copyright holder and contribution workflow?
- Whether and how to propose integration with the Lit project is a separate maintainer decision; acceptance upstream is not a prerequisite for this project's work.
