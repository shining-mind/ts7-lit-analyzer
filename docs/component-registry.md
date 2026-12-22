# Component registry

This guide explains the registry's design: its role, the entities it deals in, the invariants it guarantees, and the boundaries it deliberately keeps. It is not an API reference. The callable surface is defined by the exported types in `packages/analyzer-core/src` and the engine contracts it adopts; read those for signatures. This document covers what signatures cannot convey — why the registry exists, what it guarantees, and where it intentionally differs from the Custom Elements Manifest analyzer.

The registry provides component evidence for template analysis and other consumers. The same records serve both the CLI and the editor.

## Early editor documentation

The editor can attach Custom Elements Manifest (CEM) evidence to a validated
project lease. The registry resolves a name to a manifest entry, a discovery
record, or a component with evidence from both. The semantic view still exposes
the exact engine records. A manifest entry supplies names and prose before the
first discovery commit. It carries no checker references or navigation targets.

Once discovery commits, shared entries require a matching package instance,
module and class. For barrel imports, the current export and the verified
implementation class establish the link. An inherited event can retain its
description when the manifest class matches a verified superclass.
A final mapping or disablement displaces the matching manifest
alias. A proven public-field inventory also displaces removed fields and their
dependent mappings. An indexed registration or an uncertain mapping leaves
independent documentation intact. Events, slots and CSS metadata have open
inventories. Retained documentation grants no binding or rule authority.

## Declaration-backed dependencies

The consumer program owns every member, checker reference and navigation range.
For an installed component the optional `bindingEvidence` array records the
source, owner declaration ID, field, file and status of each supplementary
decision. `confirmed` carries the exact name. `disabled` records a verified
negative. `unverified` cannot authorize a binding. No entry means no
supplementary claim. Look up active names with `resolveAttribute`. Raw JSDoc
ranges can remain on the record after a change displaces a documented alias.
`memberConfigurations` describes conversion separately. The property type
alone never establishes a converter.

Discovery reads the local `customElements` path in package.json. An API caller
can override it per package with
`metadata: {manifests: {'example-kit': './dist/custom-elements.json'}}`.
Both paths must be relative to the resolved package root. The adapter accepts
CEM schema `1.0.0` JavaScript modules, class declarations, public fields with an
explicit `attribute`, attribute entries with or without a `fieldName`, class tags
and `custom-element-definition` exports. A standalone attribute carries its
description without creating a property. A partial manifest can establish
individual names while other attributes remain unknown. Competing unverified
field aliases are withheld together. Discovery associates
the module and declaring class before reading documentation. It ignores CEM
type strings, missing members and unsupported versions. A unique field mapping
can supply an attribute name even if installed JavaScript is missing,
unreadable or opaque. The binding alone establishes no converter. Verified Lit
renames, explicit disablement and state take precedence. An unresolved
override still blocks the inherited mapping. For an imported base, the
declaring module's TS7 resolution selects the package instance, its public
export and its own manifest. Manifest superclass references cannot redirect
that lookup.

Manifest reads have a 32 MiB per-file limit and a 128 MiB total per recovery
context or editor preload lease. Rejected manifests leave independently verified
implementation evidence available.

The existing TS7 client creates a temporary JS Program in a separate snapshot.
Its closed filesystem contains only the selected installed JavaScript. The consumer retains its own compiler libraries.
Each strategy collects its own facts. Only serializable metadata survives release
of the snapshot, including when several consumers share the results. The
consumer checker owns both operands of every assignability check.

Discovery resolves the installed package before it invokes the strategies.
It follows package export conditions, named relative exports and verified base
imports. The Lit strategy checks the local symbol of each direct named import
and the exact module. It handles aliases and JS source decorators even when
the framework declarations are absent. It recognizes the TypeScript legacy `__decorate` helper or
its named tslib import, literal keys and matching prototype receivers. It also
reads literal Lit static maps. The vanilla strategy handles public observed
accessors and global registration calls, including a separate bootstrap module. It does not evaluate package code or analyze render methods.
Unsupported transforms, ambiguous owners and collisions cannot supply a
binding. A default mapping lowercases `readOnly` to `readonly`. An explicit
`isReadOnly` keeps its spelling.

Reads stay inside the canonical package directory, including linked packages.
The optional `metadata.allowRead` callback can restrict them further. The
limits are 1 MiB per artifact, 8 MiB total, 512 candidates and 24 traversal
steps per path. The registry tracks local targets and misses separately from
program membership. Editor sessions observe these inputs while resident.
Call `update` to reconcile changed files in a standalone registry session.

## Role

The registry indexes public component records from `cem-analyzer-ts7`. It resolves attribute aliases and exposes member read and write references. The core owns the TS7 client shared by discovery and template analysis. The template analyzer uses that checker directly for Lit policy. Registry consumers need no framework selection.

A registry session is **single-project** — one TypeScript configuration, one canonical consumer program, snapshots and generations within it. Multi-project coordination and host policies (open-file tracking and scheduling) belong to the hosts; see [architecture](architecture.md). Package-specific session controls are documented in the [analyzer-core package guide](../packages/analyzer-core/README.md).

## Server snapshot ownership

Use `connectToServer(pipe)` from `@ts7-lit-analyzer/analyzer-core/server` to attach to a running TS7 server. The host obtains the API pipe and synchronizes sources. It can connect before selecting a file. Each `defaultProject(fileName)` call queries the current server snapshot. Pass the returned association and source paths to `openProject` to analyze that scope.

```ts
import {connectToServer} from '@ts7-lit-analyzer/analyzer-core/server';

async function analyze(pipe: string, fileName: string) {
  const connection = await connectToServer(pipe);
  try {
    const association = await connection.defaultProject(fileName);
    if (!association) throw new Error('No project for this file.');
    const project = await connection.openProject(association, [fileName]);
    return await project.templates.analyzeFile(fileName);
  } finally {
    await connection.dispose();
  }
}
```

Closing the connection also disposes its projects. A long-lived host can instead retain the connection and release individual projects with `project.dispose()`. A connection epoch distinguishes otherwise identical native project IDs across restarts. Multiple registries can share the client. They have independent views, semantic references and reader lifetimes. Only the connection owner closes the pipe.

To keep the same logical project, call `await connection.refreshProject(project, files, signal, {expected})` with the complete next scope. A different default project or connection requires an independent open. The optional fourth argument to both operations accepts `expected`, a map of absolute source paths to text, and a synchronous `isCurrent` callback. Include every open consumer and any tracked or restored dependencies. Acquisition alone cannot confirm editor synchronization. A `ServerSynchronizationError` means the host can retry after allowing TS7 to catch up. A missing unrelated file is allowed. Set `collectTiming` to enable or disable module-resolution fallback counts. Omitting it on refresh preserves the last committed setting.

Refresh and enrichment share one queue. A successful refresh replaces the program and view together, advances the generation and retains eligible records. Rejection before commit leaves the previous pair active. Readers already in progress keep their lease until they finish, but cannot publish obsolete checks. The host still needs to reject stale diagnostics and run all open consumers against the final generation. Closing an individual file removes it from the next template scope. Its declarations can remain in the project index.

For a server-backed view, `observedImporters` lists the scoped modules checked for unresolved imports, including reachable dependencies and files with no remaining import errors. A closed file remains in this list if another consumer still imports it. The list belongs to the same generation as `issues` and survives enrichment of that graph. It is optional on general registry views. Without it, an empty issue list alone cannot confirm that a previous importer was checked again.

The CLI continues to use `createRegistrySession` and its own spawned context. Standalone CEM discovery retains independent ownership. Neither path requires the editor or native-preview.

## Key entities

- **`WebComponentRecord`** — the engine's adopted record: a CEM `CustomElementDeclaration` (members, attributes, events, slots, CSS metadata) composed with separate identity, registration evidence, provenance, semantic references, and per-capability completeness. The registry re-exports these contracts rather than defining a parallel model; engine records are the registry records.
- **`RegistryView`** — an immutable index bound to one project, snapshot, and generation. Applying a successor discovery result yields a new view; unaffected records are structurally reused and the previous view keeps its data.
- **`SemanticReference`** — an opaque, snapshot-scoped key to a checker type. The snapshot handle store owns native types and signatures. Contracts carry the key and project and snapshot identities. The embedded owner can resolve a checked type during a read lease. Expression references are interned separately by checker type within each snapshot and never follow member successor transitions; explicitly tracked member references may resolve through structurally reused records in a successor snapshot.
- **`ConsumerProvenance`** — a consumer-facing import path (export alias, module, package) that reaches a declaration. A component imported directly and through renamed re-exports retains every path.

## Member configuration

Use `findProperty(record, 'readOnly')` for the JavaScript name and `resolveAttribute(record, 'readonly')` for its default Lit attribute. An explicit alias replaces the default, even when the spelling is identical. Exact lookup preserves vanilla names too. State and `attribute: false` disable reactive mapping. If a subclass supplies unresolved options, inspect `record.analysis.issues`. The inherited alias is unavailable until the effective mapping is known. Property references remain available.

After collection or enrichment, `WebComponentRecord.memberConfigurations` holds optional evidence for the effective configuration of each configured member. A `MemberConfiguration` records the strategy, property name, origin, source file and UTF-16 range. Its attribute mapping distinguishes a default name, an explicit alias, a disabled attribute and an unresolved configuration. Check attribute coverage before treating missing information as meaningful.

Each `MemberOptionEvidence` gives an option name, the range of its value and a description of its syntax. Lit records `type` and `converter` independently. A reference such as `String` or `codecs.flag` preserves the spelling without proving runtime identity. Functions retain only their form. An inline converter object lists known `fromAttribute` and `toAttribute` keys and flags incomplete key information. Unsupported expressions have an unresolved value. Reading this data never runs a converter or requests a checker type. The property checker continues to use the declared read and write types.

## Invariants

**Canonical identity is authoritative.** Declaration identity uses the canonical real-path module plus qualified symbol name and is stable across edits; source ranges are separate evidence and may shift. Consumer-facing aliases and modules are additive provenance, never a replacement for canonical identity.

**Completeness is explicit, per capability.** Each capability is `complete`, `incomplete`, or `not-collected`. Lazy entries that have not been enriched are `not-collected`, never silently complete; unresolved or error-typed semantics are `incomplete` with their issues, never presented as a successful check. For optional metadata (events, slots, CSS), an empty `complete` capability means **undocumented**, not a confirmed absence — without a manifest, absence cannot be proven. Material Web's `MdDialog`, for example, has complete property semantics but undocumented slots.

**Semantics are checker-only.** Type queries and assignability delegate to the engine through references from one project and snapshot; cross-project and cross-snapshot references are rejected. CEM `type.text` is display documentation, never an assignability input or fallback. Display-oriented features (hover, completion) legitimately consume metadata and materialized text; the checker-only constraint applies to checking, not displaying.

**Cancellation respects the discovery commit.** A cancelled read or a mutation aborted before commit rejects without replacing the current view. After discovery commits a scope change, overlay update, or removal, the registry returns the corresponding view even if cancellation arrives during cleanup. Cancellation does not terminate native requests.

**Discovery scope and template inputs have distinct boundaries.** Explicit standalone package roots can supply public components in eager and lazy modes. Including a dependency in discovery never makes its templates eligible for analysis.

## Boundaries and intentional differences

**Superclass provenance is richer than the CEM analyzer.** The CEM analyzer chooses `package` XOR `module` by import-specifier form, so a base imported through a relative specifier inside a dependency loses its package identity. The registry resolves the base through the checker to its canonical declaration: dependency bases carry the canonical package name and declaration module path (including relative imports within a dependency), local bases carry module identity, and built-in bases carry only the class name. This is schema-valid (the CEM `Reference` shape permits both fields) and required for dependency declaration identity; it is a documented compatibility difference, not CEM-identical output. Class-level JSDoc metadata is likewise inherited from checker-resolved base classes with subclass precedence and declaration authority.

**Unsupported metadata is explicit.** Slots and events come from JSDoc and inherited base documentation, never from dependency `render` implementations. The optional Custom Elements Manifest adapter supplements public field metadata. Source discovery works without a manifest.

## Where to look

See the [analyzer-core package guide](../packages/analyzer-core/README.md) for the public surface and session controls. Behavior is covered by package-local unit tests and `tests/registry-integration.test.ts` against the shared webcomponents fixture; engine inheritance and provenance scenarios live in the engine's own tests.
