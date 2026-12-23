# Known boundary deviations

Five responsibilities currently sit outside their proposed package boundaries. They help keep editor checks incremental. Any refactor must keep the same TypeScript program, reuse verified work and preserve the response time of the first editor request.

The proposed moves below require a coordinated change to the [accepted specifications](../openspec/specs/).

## Target boundary

| Package            | Proposed responsibility                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cem-analyzer-ts7` | Discover component APIs, registrations, inheritance, framework configuration, documentation and checker-backed member types. Track the inputs and snapshots needed to keep them current. |
| `analyzer-core`    | Extract and analyze consumer templates, check assignability, provide shared editor features and coordinate analysis tracing.                                                             |
| `vscode-extension` | Manage the editor connection, document lifetimes, scheduling and presentation.                                                                                                           |

The distinction matters for type checks. Retrieving the type of a member belongs to discovery. Deciding whether another type is assignable to it would move out of discovery, even when that decision helps recover component metadata.

## BD-1: Consumer template extraction lives in discovery

**Today.** `DiscoverySession.extractTaggedTemplates` resolves tags, records static segments and expression ranges, and caches the result per snapshot. Core uses those records to build markup documents for HTML and SVG and stylesheet documents for CSS and SCSS.

**Proposed change.** Move extraction, its public types and its cache into core. Keep the existing checker lease, resolve repeated tags once and register expression nodes during the same traversal.

**Verify** aliases, nested templates, raw and cooked segments, UTF-16 ranges, lookup counts and reuse of parsed documents across snapshots.

## BD-2: Discovery classifies template edits

**Today.** `observedBindingEdit` uses the previous and current checkers to establish whether a template edit can change the tag's result type. A safe edit can shift source ranges without rebuilding the project index.

**Proposed change.** Let core classify the edit. Discovery can consume a verified description of the affected ranges without inspecting tagged templates or call signatures.

**Verify** static text and substitution edits, nested templates, ambiguous signatures and cancellation. Compare results with fresh discovery and check which records kept their identity.

## BD-3: Discovery performs assignability checks

**Today.** The registry delegates assignability to `DiscoverySession.isAssignable`. Discovery also calls the TypeScript checker to verify that an installed mixin preserves its base.

**Proposed change.** Keep member type retrieval in discovery. Move both checks to a semantic service that uses the same captured project and snapshot. Supply verified mixin results through an explicit contract.

**Verify** read, write and signature references, stale or foreign references, cancellation and pending readers. Exercise both accepted and rejected mixins. Relevant declaration changes must invalidate earlier decisions. Ordinary template edits must avoid rereading installed artifacts.

## BD-4: Discovery owns analyzer-wide tracing

**Today.** The discovery package uses `AsyncLocalStorage` to attribute work across discovery, template analysis and editor callbacks. This gives it responsibility for counters outside component discovery.

**Proposed change.** Move tracing and callback binding to core or a shared instrumentation package. Give discovery an optional observer that does nothing by default. Keep discovery independent of core.

**Verify** nested, overlapping, failed and cancelled operations. Keep counter names stable, bound the history and avoid wrapping TypeScript program objects or changing their prototypes.

## BD-5: Cold-only template admission lives in the VS Code host

**Today.** Before the first verified template range exists, `possibleTemplate` scans tokens to decide whether a request can wait for startup. This check cannot establish that the tag belongs to Lit or authorize a result. The host imports the TypeScript scanner at runtime even though the extension lists TypeScript as a development dependency. The bundle includes the scanner.

**Proposed change.** Expose a synchronous text-only check from core and remove the host's runtime scanner imports. Keep the five-second startup limit, document identity checks, cancellation and save-only behavior.

**Verify** nested substitutions, unfinished literals, ordinary TypeScript positions and unrelated tags. Compare first requests after window restore with later requests. Include scanning in startup latency and check that it adds no server calls.

## Performance invariants for every remediation

- Use one final program and checker per published snapshot. Keep both operands of every assignability check in that snapshot.
- Preserve reader leases, ordered publication, bounded retention and rejection of obsolete results.
- Reuse unchanged imports, registrations, dependency metadata and enriched records. A verified template-only edit should avoid a full traversal, reindexing and unrelated component collection.
- Compare work counters as well as output and latency. The [editor measurements](research/2026-12-21-performance-report.md#work-per-edit) show why this matters. In the template edit cases, the analyzer checked the changed file's metadata twice and skipped import resolution and dependency JavaScript parsing.

## Coordinated remediation checklist

1. Propose one OpenSpec change covering `ts7-component-discovery`, `component-registry`, `lit-template-analysis`, `editor-host-orchestration`, `vscode-lit-analysis` and `package-testing`. Record the changes to public contracts and the regression cases above.
2. Add checks for forbidden discovery exports and imports and for TypeScript parsing in the extension host.
3. Run the [workspace checks](../.agents/docs/tooling.md), including discovery, core and real Extension Development Host tests.
4. [Compare the two revisions](../.agents/docs/performance.md#compare-two-revisions) on template edits, large projects, editor discovery and first requests. Record server calls, source reads, indexing, resolution and component collection. Keep timings outside version control.
5. After validation, update the architecture and accepted specifications. Remove resolved entries and retire this document once all five moves are complete.

The [editor invalidation decisions](research/2026-12-21-editor-invalidation-decisions.md) explain the trade-offs behind the current implementation.
