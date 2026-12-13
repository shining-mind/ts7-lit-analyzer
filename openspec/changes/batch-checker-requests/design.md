# Design

## Context

The async TS7 client coalesces requests queued together. A single checker query is only part of the cost. The shared project context also pays for graph expansion, source transfer, framework scans and metadata.

## Goals / Non-Goals

Aim for 10× elapsed speedup. Report cold end-to-end, warm operations and checker-heavy stages independently. Do not equate transport reduction with latency improvement. Keep one final program, exact checker semantics, complete evidence and the existing lazy boundary. Exclude native runtime changes and persistent caches.

## Decisions

- Measure the sequential implementation on the same fixtures and profile phases before choosing batch widths. Check an isolated wide class as well as Material Web and the large project. Time a field type change through enrichment and the next member query separately from registration edits.
- Use bounded groups for independent reads. Wait for every started sibling before propagating the first failure in input order. Do not dispatch a later group after failure. Respect logical cancellation and check currency at publication.
- Assemble ordered results outside concurrent reads. Preserve source, export, registration, member, parameter and issue order. Keep dependency frontiers and inheritance links sequential where a later input depends on an earlier result.
- Use the existing handle store for each snapshot. Preserve distinct member origins and read, write and signature roles. Any reuse of native evidence stays scoped to the current checker. Keep candidate filtering, declaration authority and successor eligibility intact.
- Avoid redundant program builds where the required root set is unchanged. Check overlay invalidation, source redirection, pruning and disposal. Keep independent owner and input modes.
- Share unaliased primitive display text only within one checker. Resolve each contextual type against its original declaration. Apply the same metadata eligibility check before eager member collection and at publication.
- For lazy overlay updates, compare the ordered graph and both versions of the affected source syntax. When only tag literals in a trailing block of global registrations change, rebuild their neutral evidence and ranges, preserving JSDoc priority. Use a full index scan when this cannot be proven. Always build the successor program and invalidate affected enrichment.
- Share class resolution between collection and lazy queries using declaration evidence within the snapshot. Share in-flight and successful lazy member queries by origin in the snapshot resolver. Keep neutral extraction records private to the snapshot and copy them for callers. Evict failed lookups, discard unknown member names and retain the original cancellation and publication checks.

## Risks / Trade-offs

Concurrent work increases peak memory and can reorder writes. Check failure, retry and stale readers under load. A native program build, parsing and required input transfer can limit total speedup even when most round trips are eliminated.
