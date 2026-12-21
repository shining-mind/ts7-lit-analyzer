## Context

VS Code handles map decoding and local files. The existing analyzer server syntax verifier checks identity on the emitted and original declarations.

## Decisions

Try the exact identifier first. Distinguish an absent segment from an explicitly unmapped or invalid entry. Only named JSDoc targets can use the fallback. Require two exact mappings to the original comment boundaries in one permitted file, including the exclusive end at a line boundary. Never approximate offsets or search for the first name in a file.

Use the current program's declaration syntax and the existing isolated source lease. Preserve the emitted comment range from the discovery syntax tree so a glob such as `assets/**` in the description cannot impersonate the opening delimiter. Match the precise comment, owner, tag kind and name with a unique result in each block. Reject changed owners, duplicates, malformed blocks and stale requests. Return the original tag's full and identifier spans. Preserve direct dispatch results, file trust checks, cancellation and view-scoped cache validation. No new TS project, editor setting or change to binding authority.

## Verification

Use the existing unmodified declaration map fixture, installed extension and linked dependency probes. Exercise duplicate, stale and mixed links and compare navigation counters and timings before and after.
