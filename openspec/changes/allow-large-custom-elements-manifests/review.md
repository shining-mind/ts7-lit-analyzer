# Review

## Merge blockers

### 1. Manifest reads and JSON parsing are unbounded

**Severity:** high — availability and memory safety

**Evidence:** `design.md:7-9`, `specs/ts7-component-discovery/spec.md:3-5`, and `packages/cem-analyzer-ts7/src/recovery/artifacts.ts:156-166,198-248,262-268` remove both the per-file and cumulative byte limits for manifests. The synchronous reader allocates `stat.size + 1` bytes, the startup reader uses unbounded `readFile`, and `readManifest` then parses the complete string with `JSON.parse`. A package-advertised local CEM can therefore make the CLI or Extension Host allocate an arbitrary amount of memory and synchronously parse an arbitrary amount of JSON. The 512-path limit does not bound the size of any one manifest or their total size. The documented performance risk does not provide a resource bound or a failure scenario for exceeding one.

**Required fix:** Introduce independent finite manifest per-file and cumulative budgets large enough for the pinned Material Web manifest. Keep those bytes independent from supplemental JavaScript accounting, check the limit again on the opened descriptor before allocation, and reject an over-budget manifest without affecting independent implementation evidence. Document the manifest-specific limits and their precedence in the requirement.

**Regression coverage:** Read a manifest just below the new limits; reject one byte above the per-file limit and a set of individually valid manifests above the cumulative limit; verify that supplemental reads retain their original budgets and that an over-budget manifest cannot discard independently verified JavaScript facts.

## Specification and parity notes

- The separation of manifest and supplemental observations preserves per-purpose caching and invalidation for the same path, including a path that is oversize as JavaScript but valid as a CEM.
- Legacy manifest behavior has no executable baseline in `docs/parity.md`; this change is a TS7 capability extension, so there is no legacy parity claim to verify.
- Performance measurements were excluded by the review request. Performance observations are based on control flow and allocation behavior only.

## Implementation review

No additional correctness finding was confirmed in the per-purpose observation and invalidation changes. The implementation preserves separate supplement and manifest results for one path, rechecks each purpose against its own stamp, retains the 512-distinct-path bound, and keeps supplemental byte accounting unchanged.

Checks run:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` — passed.
- `pnpm exec openspec validate --all --strict` — 11 items passed.
- Focused recovery, semantics, tagged-template and registry tests — 28 passed.
- `node --test tests/declaration-metadata.test.mjs tests/discovery-integration.test.ts` — 191 passed, including the large-CEM alias/replacement scenario and Material Web discovery checks.
- `pnpm test:discovery` — 365 package tests and 8 integration tests passed.
- `pnpm test:registry` — 14 passed.

The unbounded manifest allocation and parse in finding 1 remains a merge blocker; the passing tests exercise large valid input but no upper bound or over-budget failure. The full `pnpm test` command and performance measurements were not run.
