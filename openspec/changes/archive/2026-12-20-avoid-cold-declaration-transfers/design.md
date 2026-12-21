## Context

The discovery session owns program input preparation, graph expansion and metadata collection. VS Code retains its canonical Native Preview program. This optimization targets the configured lazy client used by CLI.

## Goals / Non-Goals

Reduce heavy cold CLI work without adding a program or changing project membership, selection, resolution, recovery or type semantics. Do not infer identity from a disk reread for a supplied snapshot. Keep existing eager and supplied paths when proof is unavailable.

## Decisions

Use the existing configured project's membership as a candidate list. Only exact declaration text supplied to the owned TS7 program can authorize omission. Screen a bounded set of large dependency declarations conservatively. Begin with self-contained ambient namespaces using export assignment. Decline uncertain lexical constructs, possible imports, registration, decorators, metadata or external ancestry. Keep ordinary graph nodes and provenance, and let checker operations request real syntax on demand. A negative decision is only about graph and metadata scanning. Confirm final membership in the program. If a tag map or definition resolves to a screened declaration, include its syntax and repeat classification before publishing. Interface merges and external augmentations can contribute ancestry.

Tie decisions to the actual build, including expansions, and prefer real overlays. Never count optimization inputs as user overlays. Fall back for virtual or ambiguous identity, unsupported encodings, changed or conflicting inputs and project references without proof. Preserve snapshot leases and cancellation. The editor uses the existing complete path unless it has equally strong evidence.

When the build carries pinned declarations, check TS7 program membership before promoting another layer of imports to roots. Rebuild before accessing missing members and always finalize the same root set. This bounds repeated serialization without dropping inputs or constructing a separate indexing program.

## Risks and verification

Compare optimized and unscreened registration and semantic results with imported and unopened sources. Test stale work, overlay addition and removal and project references. Measure 1cd9225 and the candidate serially on the small and heavy CLI controls, memory, Material dashboard, edits, and real editor A, A+B and edit A. Separate timings from counters, note shared host and sampled memory limits.
