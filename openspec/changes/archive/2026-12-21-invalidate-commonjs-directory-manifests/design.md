## Context

The discovery graph owns import resolution and reuse. This change targets existing supported require and import-equals edges. It does not enable ESM directory imports or change checker selection.

## Decisions

Track the normalized directory package.json candidate even when absent. Leave the decision about the actual target to the TypeScript resolver in the successor. Retain the current provenance, graph pruning and transactional publication rules. Use the same input evidence to invalidate dependent records and inherited documentation when a manifest changes. Keep unrelated edges reusable and avoid new file-system reads on unchanged resolutions.

## Risks and verification

An unchanged class may inherit through a redirected base and require fresh metadata. Compare eager and scoped lazy results to fresh scopes for redirects and removal. Include a still-reachable prior target, an independent component and a NodeNext ESM negative control. Check graph replay and run paired discovery scenarios.

A lookup candidate is separate from known package-identity evidence used by recovery. A manifest edit can change the export surface through a chain of re-exports. Recheck consumer aliases on the complete current graph, retaining unaffected records and collecting changed registration sites. Stage eager documentation in a separate cache so cancellation cannot expose candidate base links.
