## Context

TS7 component discovery owns installed artifact matching. Registry, core, CLI and VS Code consume the same declaration-backed facts.

## Goals / Non-Goals

Support inherited and direct manifest bindings without executing dependencies, repairing source paths or making declaration maps authoritative. Keep the existing registration and standalone documentation policies.

## Decisions

Use the importing declaration's resolved edge and package conditions. Bound traversal with existing identity, cycle and resource checks. Match each manifest to the package and module selected independently of its metadata. A manifest superclass is descriptive only. Decline ambiguous owners and conflicting mappings. Ignore unmatched source references individually.

Keep verified JS names and explicit negatives authoritative per field. A proven uncertain override is a barrier to inherited facts. For an otherwise unknown name, accept the unique explicit manifest binding even on opaque or failed reads. Keep provenance and consumer checker targets. Never infer conversion from the manifest or silently discard incomplete coverage. Use existing artifact observation and invalidation for selected nested dependencies.

## Risks and verification

Multiple installations can leak facts if keyed by name. Compare derived-only, explicit and competing imports, cached and fresh results, opposite request orders and both collection modes. Exercise CLI and Extension Host and measure against fa407c4.
