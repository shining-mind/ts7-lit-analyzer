# Why the editor invalidates only affected inputs

Why was typing slow when discovery already reused component records?
The editor spent most of its time proving that the records were still valid.
On the original typing fixture, all 180 dependency edges survived an edit,
yet discovery checked all 180 resolutions and queried file metadata 383 times.
A test that checked only object identity passed.

The editor now tracks changes between verified TS7 snapshots. When the evidence
is sufficient, it updates the edited file and follows only affected dependencies.
A gap in observation requires reconciliation. The [architecture](../architecture.md#continuous-editor-observation)
describes the current flow. These notes explain the decisions behind it.

## What carried over from legacy

The legacy plugin at `a518bf7c84ac338a7e8ab3db9dad006c06144426` tracked
processed source identities, related derived classes to their declarations
and cached merged tag data. Two ideas transferred to TS7.

- **Index dependencies in reverse.** Looking up a previously unused component
  used to scan exports across the project. Keeping export names by declaration
  makes that lookup local at a memory cost proportional to registered exports.
  The index contains no checker symbols, types or syntax nodes.
- **Separate name lookup from diagnostics.** A verified receiver can supply
  binding names while the editor is still running rules on the current file.
  A missing-import check can finish later.

An unchanged tab can belong to a changed TS7 program. All type queries use
the current checker. The CLI and standalone callers without continuous
observation still verify their inputs independently.

## Which changes can stay local

A method with an explicit return type can keep its public signature when its
body changes. A similar edit with an inferred result can change a consumer's
type. A registration call inside either method can change the registry.
Framework strategies inspect the relevant syntax before allowing reuse.

A text search for `@` mistook an HTML event binding for a decorator and
triggered a checker request for hundreds of properties. It also missed an
escaped identifier in a supported static getter. Syntax identifies possible
metadata. The checker establishes ownership and decorator identity.

Import edits require both the old and new graph. Removing a route can expose
a different exporter, change registration order or disconnect a component.
The project index and open templates can reach the same file in different
orders. Keeping their orders separate lets discovery reuse unchanged exports
even when it must reorder entries in memory.

## Why the editor watches resolved imports

An unresolved import can start working when a file appears. A resolved one
can also change when a higher-priority source appears beside a declaration.
A manifest can redirect an import between two existing program members.
Comparing only the file list missed that redirect.

The editor records search locations and physical link targets while the
program is current. The old subscription retains its targets until the new
one takes over. Looking up the target only after a link replacement loses
the identity of the file that just disappeared.

Watching more directories increases startup work and produces unrelated
notifications. Importers in the same directory share package searches.
Each project checks whether an event can affect its inputs before scheduling
work. If disk changes reach the editor ahead of TS7, a fresh resolution
check can reject a stale snapshot. Only TS7's program supplies analysis data.

## When a suggestion can arrive before diagnostics

After a verified local edit, a name request can use the current markup and
an already enriched receiver. Delivery still checks project ownership,
generation, document version and contributing inputs. The result grants
no authority to publish diagnostics or advance coverage. Values, hover,
definitions and requests needing enrichment wait for acceptance.

Cancellation can occur after discovery adopts a program but before rules
finish. The next edit inherits outstanding consumer checks. Otherwise a
local edit could silently discard work caused by an earlier shared change.

Two editor behaviors made this distinction visible.

- **Holding Backspace.** Deleting one closing brace caused the parser to
  absorb six later members into a broken interpolation. A short wait within
  the debounce window lets a newer edit supersede that parse. A foreground
  request bypasses the wait. If typing stops, reconciliation still runs.
- **Reloading a window.** Opening every restored tab started unrelated
  projects, while a request sent during startup could return empty and
  never be retried. The host tracks dormant tabs separately and lets the
  first request wait for active startup within a timeout.

## Inherited attributes in compiled packages

A property hover can succeed from a declaration even when every ordinary
attribute is missing. In the [bundled fixture](../../tests/fixtures/bundled-mixin.mjs),
adding `_Base.version = 2` invalidated the entire class and hid both the
component's own `width` and its inherited `appearance`.

Recognizing one utility by name failed as soon as the base gained another
static field. The [initializer check](../../packages/cem-analyzer-ts7/src/recovery/static-setup.ts)
follows constructor aliases and distinguishes independent data from writes
that can change metadata. An inherited call needs a verified definition
along the class chain. Dynamic writes and escaping prototypes remain unsafe.

A local forwarding method masked a second failure across package boundaries.
The [separate inheritance fixture](../../tests/fixtures/inherited-statics.mjs)
keeps the original inputs intact and exercises both direct and mixed
inheritance without a manifest or source maps. Check the actual names,
Boolean bindings and value choices alongside the property hover.

## How to verify a future optimization

Use the [performance report](2026-12-21-performance-report.md#reproduce-the-comparison)
for revisions, versions and commands. Compare results with fresh discovery,
then check [work per edit](2026-12-21-performance-report.md#work-per-edit)
separately from latency. A fast suggestion can hide an expensive rule pass.
Match the [debug trace](../editor-acceptance.md#read-one-edit-in-output)
to the same project and document version, including cancelled attempts.

The language services use different process layouts. Extension Host CPU
samples cannot isolate either analyzer's cost. Compare verified response
times, delivery before the next edit and the work that grows with project size.
