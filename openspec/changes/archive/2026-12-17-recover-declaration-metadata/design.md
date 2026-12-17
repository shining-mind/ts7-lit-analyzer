# Design

## Context

The [study](../../../docs/research/2026-12-17-declaration-metadata-recovery.md) separates three observations. A member can survive declaration emit. Its Lit options can disappear. A declaration map can still find the source even when the installed JS is older. The current [compiled decorator reader](../../../packages/cem-analyzer-ts7/src/strategies/lit.ts) uses checker symbols in its own program. An adjacent JS file has no such symbols in a declaration-only program.

## Goals / Non-Goals

Recover independently usable registration, documentation and binding facts on demand. Keep one canonical consumer snapshot for all type checks and the current diagnostics policy for both hosts. Preserve supported project discovery, including registrations outside the current file.

Exclude runtime execution, arbitrary bundle analysis, dependency template analysis, manifest generation and opening resident dependency projects for recovery. A library opened for editing can still own its own project. Declaration-map navigation is a separate #62 deliverable. This change protects canonical targets and does not change the editor's target selection contract.

## Decisions

### Resolve one dependency identity

Start with the selected consumer export and its canonical declaration. Retain the package instance, real path, original path, subpath, active conditions and re-export chain. Resolve the matching runtime branch for that import mode, without the types-only condition. Follow explicit package links, literal relative re-exports and the proven declaring base. A nearby implementation with the same spelling is insufficient. Reject an ambiguous association locally. Do not compare the public shapes of JS and declarations or diagnose missing runtime exports.

Treat a verified symlink target as its own package root. Validate canonical paths before reading. Allow only local files inside that root or an explicitly resolved dependency's own root. Reject remote URLs, escapes, symlink loops and unsupported schemes. Apply existing host trust restrictions. Never import dependency modules, run build tools, evaluate getters or invoke converters. Parsing is confined to relevant artifacts and public API evidence.

### Resolve a fact at a time

1. Preserve canonical declaration facts, verified in-program configuration and explicit documentation. A mapped source supplies no runtime evidence. Keep class shape, inheritance, types and navigation exclusively on the declaration side.
2. Read the optional local CEM through the adapter in #6. Support package-advertised and explicitly supplied local manifests. Validate the supported schema and resolve module, export, declaration, owner and field. A standalone documented attribute may stand on its own. Never manufacture a field from it. Keep CEM type strings separate from semantic references.
3. Resolve effective configuration by declaring member and receiver before publishing any field-linked alias, including a preserved `@attr` or `@attribute`. Validate mutable claims on first demand against relevant installed JS (#62) unless matching current evidence is cached. Use the same decision regardless of lookup order.
4. Apply inheritance, overrides and explicit negative evidence before exposing names. A nearer indeterminate write blocks only facts it could replace. Withhold conflicting bindings when precedence cannot establish a unique winner.

### Separate documentation from effective bindings

A verified current Lit mapping wins over conflicting CEM and field-linked documentation. For `@attr appearance` on `variant` followed by a JS-only rename to `variant-name`, expose only `variant-name`. Disabled attributes and state expose neither alias. Retain the declaration description and exact documentation and member ranges. Filter displaced names out of all binding lookups, including the fallback that searches named JSDoc for definitions. The original property remains navigable.

Scope displacement to the proven field association. A standalone class-level `@attr` without a proven field remains eligible for ordinary completion, documentation and named navigation. Never infer that association from a matching spelling alone. The field-specific decision does not remove independent platform support.

### Distinguish missing and unverifiable implementations

For a valid CEM mapping from `appearance` to `variant`, first preserve independently confirmed declaration evidence. The following outcomes concern facts relying solely on the CEM.

| Runtime evidence                                                    | Effective binding                                               | Documentation and coverage                                                                                            |
| ------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Resolution establishes that no implementation exists                | Accept the unique manifest alias and its provenance.            | Keep linked prose. No missing-JS issue solely for absence. A required conversion without evidence remains incomplete. |
| A candidate resolves but cannot establish the mapping               | Withhold the CEM-only alias and any dependent conversion.       | Retain prose and canonical member evidence separately. Report incomplete attribute coverage for the affected binding. |
| Verified implementation agrees or supplies a different name         | Publish only the verified effective name and supported options. | Preserve applicable descriptions and ranges. A resolved disagreement alone creates no coverage issue.                 |
| Verified implementation disables the attribute or establishes state | Suppress the displaced mapping and any guessed default.         | Keep property evidence. A proven negative alone creates no coverage issue.                                            |
| Mapping is verified but the inbound converter is unknown            | Keep the name and target. Omit conversion-dependent operations. | Only required conversion checks are incomplete.                                                                       |

A denied resolution, failed read, parse failure, opaque transform, cycle or exhausted budget cannot prove absence. Do not retry these as declaration-only installs. Re-evaluate the blocked candidate when relevant inputs or access conditions change. If a previously accessible file disappears, distinguish a confirmed absence on fresh resolution from a transient failure. Do not retain stale successful answers during a failed validation.

A separate registration module may bind an imported, verified class without a tag map. With no installed implementation, accept unique CEM class tags and definition exports. Preserve standalone documented CEM attributes without creating a property. Withhold conflicting manifest and field documentation names in the absence of a verified winner. Track incomplete coverage of other attributes separately from the absence of JS itself. A valid CEM mapping can supply the ordinary name and owning field independently of the converter. A manifest description alone only provides display text. A documented field with no attribute mapping still has property semantics. The [legacy heuristic](../../../docs/research/2026-12-17-declaration-metadata-recovery.md#alternatives-and-costs) would also offer ordinary fields and disabled attributes. Reject it in both hosts.

### Prove Lit origin in supplementary JS

Create a short-lived checker-backed JS Program on the existing API connection with a closed filesystem containing only approved runtime inputs. Share a build across consumers of one verified scope. Dispose its snapshot on success, failure and cancellation. Cache only serializable facts across queries. Never transfer checker objects, member types or inheritance authority between Programs. The shared recovery code resolves package identity and ownership, observes files and invokes the supplied strategies. Only the Lit strategy recognizes Lit imports, base classes, decorators and options. The vanilla strategy handles registry calls and observed attributes.

Use the checker identity of a local named import and the exact supported module to establish direct origin even when framework declarations are absent. An unknown alias target can be shared by unrelated imports and cannot prove identity. Leave ambiguous origins incomplete. Support JS source decorators alongside compiled forms. Initially support named ESM imports from the Lit decorator modules recognized by discovery, including local renames, and the verified legacy TypeScript helper form. Check lexical scope, helper origin or recognized emit shape, literal member or tag and receiver identity. Require a unique link to the declaration through the package export or resolved base. A shadowing parameter, similar helper name, dynamic target or unrelated decorator is insufficient. Do not admit runtime-only members into the checker.

Reuse the existing option semantics for literal configurations and supported static property maps, including overrides and uncertainty. Require a proven Lit owner for static Lit configuration. Preserve existing support for literal registry calls and observed attributes with eligible accessors. Retain explicitly documented events. Supplementary JS cannot furnish a checker type for dispatches outside the consumer program. Use the original declared spelling for property access. On verified `readOnly`, both `@property()` and `@property({attribute: true})` produce only `readonly`. A literal alias such as `isReadOnly` keeps its exact spelling. A declaration by itself supplies no implicit mapping. No recursive search of the dependency tree is permitted.

### Keep publication and invalidation coherent

Discovery records each fact's origin, owner and status independently from CEM fields. The registry exposes immutable serializable data and current checker references. Track resolved files, lookup misses, package redirects and configuration in a separate dependency set, outside TS7 program membership. Bound traversal by the requested export and owner chains, deduplicate canonical nodes, reject cycles and stop safely on resource limits. Share parsing by verified content and extractor version. Scope resolved ownership and effective facts to the consumer, conditions and current view.

Observe creation, replacement, deletion and redirection, including files outside open tabs. Revalidate before publishing. Replace affected evidence and invalidate dependent enriched records and template results together, even if TS7 reuses the same program. Keep existing readers on their leased view. Discard superseded work. Reuse unchanged records only with proof, otherwise refresh conservatively. Never use a package name, declaration timestamp or manifest version alone as freshness evidence. Release observers and caches on eviction, restart and disposal.

### Consume only the evidence each operation requires

The [feature matrix](../../../docs/research/2026-12-17-declaration-metadata-recovery.md#feature-decisions-for-81) applies across hosts. Core owns the binding decision. A name can be known while a value check is incomplete. An absent mapping with incomplete coverage cannot prove an unknown attribute. Do not suppress a proven incompatible property write. Keep diagnostics for complete scopes, global HTML fallback, existing rule settings, suppression and CLI exit codes.

## Risks / Trade-offs

- A manifest and the implementation can drift independently. Validate only demanded bindings and reuse current evidence. Record a missing implementation separately from an unverified candidate so failed reads cannot authorize stale bindings.
- Package export conditions and mixins complicate ownership. Prefer a localized gap to a guessed association. Exercise ambiguous and negative cases alongside successful ones.
- First access may require extra reads. Measure cold and warm work independently, including negative lookups and repeated consumers. Stable warm queries should reuse the accepted view without new reads.
- Broader file observation can over-invalidate. Track actual dependencies and retain independent project results where exclusion is proven.

## Migration Plan

Review the policy under #81. Implement the optional manifest reader under #6 and the complementary JS path and integration under #62. Keep the existing declaration path functional after each slice. Keep the change active until integrated behavior passes both hosts. Roll back by bypassing supplemental providers, discarding derived caches and rebuilding the authoritative view. No package rewrite or persistent data migration is required.
