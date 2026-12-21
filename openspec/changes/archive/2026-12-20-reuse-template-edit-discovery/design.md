## Context

The supplied-program path in cem-analyzer-ts7 owns discovery reuse. The checker, template analysis, editor freshness checks and CLI program remain authoritative.

## Goals / Non-Goals

Optimize ordinary tag and event typing inside a method returning a tagged template. Keep the existing standalone optimization. Leave cold indexing, standard library transfer and completion triggering to their own issues.

## Decisions

- Accept a contiguous edit only within static literal text in corresponding complete template nodes of a method return. Compare the surrounding source including expressions, tag, method and global block. Exclude parse errors and edits crossing syntax boundaries. No framework-specific tag recognition is needed.
- Track range-only changes separately. Recheck program identity, options, membership, source metadata, other files, package evidence and resolutions as before. Require a stable project graph, configuration roots and current artifacts for this shortcut.
- Rebase enclosing and subsequent UTF-16 evidence into a successor index. Invalidate affected records including records referencing changed declarations or registrations. Retain unaffected enriched records by identity. No stale checker handles cross a generation.
- Preserve cancellation, read leases, atomic commit and metadata validation at publication. If the proof or range mapping fails, use ordinary discovery. Never let a change to the edited file hide other inputs.

## Risks and verification

Compare with fresh discovery including moved declarations, imported components and edits to interpolations, global tags and external artifacts. Measure before and after serially from 9ee2690. Measure timings without observation hooks and inspect structural counters separately.
