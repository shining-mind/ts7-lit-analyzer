## Context

TS7 discovery matches the exported class using framework-independent JavaScript syntax. Only the Lit strategy recognizes decorator helpers and evaluates Lit metadata. Application projects, registry ownership, CLI and editor presentation stay unchanged.

## Decisions

- Recognize a named class assigned to a single declared local temporary with a matching final expression. Require an unambiguous outer binding and export. Accept only direct styles assignments on the same temporary. Reject property map writes in the sequence. A different outer binding with the same inner class name cannot supply facts. Do not infer identity through arbitrary factory calls or mixin rewrites.
- Read a relative default helper through the same bounded package-local artifact reader used for other supplements. Inspect the complete supported helper implementation and default export, and check the actual imported binding and decorator receiver in the isolated checker. A file name or an import name alone is insufficient. Never execute it. Observe invalidation, including absent, denied and changed files.
- Bound module traversal and named export visits separately. Multiple names re-exported from the same file must not consume the file budget once per name. Retain the existing file, byte and package boundaries and a separate finite bound on name visits.
- Apply confirmed Boolean conversion only to eligible declared fields. Keep CEM name-only fallback independent from conversion and retain scope, stale-view and checker isolation rules. Do not add a package dependency or trust a user path by convention.

## Verification

Exercise a consumer with an installed subclass and an inherited public subpath. Check ordinary and Boolean names, property, hover and navigation in lazy and eager sessions, CLI and a real editor. Cover incorrect owners, modified imports, denied reads and invalidation. Measure discovery, metadata and editor costs before and after.
