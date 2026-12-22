## 1. Discovery

- [x] 1.1 Separate manifest and supplemental byte accounting while preserving reads, invalidation and package validation.
- [x] 1.2 Verify a large manifest, replacement and the remaining implementation budget with regression tests.

## 2. Evidence

- [x] 2.1 Verify the published Material Web CEM with the production adapter and re-run the paired editor workloads.
- [x] 2.2 Run discovery and CLI compatibility checks, paired performance comparisons and OpenSpec validation.

## Review resolution

- [x] Bound saved and overlaid manifest reads to 32 MiB per artifact and 128 MiB per context. Verify both limits and preserve verified JavaScript bindings when the manifest is rejected. See [finding 1](review.md#1-manifest-reads-and-json-parsing-are-unbounded).
