# Performance measurements

Use the [local performance instructions](../.agents/docs/performance.md) for before-and-after checks with `pnpm perf`. The measurements below are historical observations for specific revisions.

This document records a small, reproducible baseline for the host policies in [#22](https://github.com/shining-mind/ts7-lit-analyzer/issues/22). See the [cross-host evidence in #26](https://github.com/shining-mind/ts7-lit-analyzer/issues/26#issuecomment-7684032762).

## Reproduce

From the repository root, using the pinned Node.js and pnpm versions:

```sh
pnpm --dir tests/fixtures/webcomponents install --frozen-lockfile
pnpm build
probe=openspec/changes/archive/2026-11-24-add-analysis-host-policies/probes/host-policy-performance.mjs
sed 's/^const repoRoot = .*/const repoRoot = process.cwd();/' "$probe" | node --input-type=module - --runs=3
```

The probe uses only the public `@ts7-lit-analyzer/analyzer-core` session API. It runs eager and lazy scenarios serially and emits JSON containing the environment, fixture revision and status, every operation sample, and min/median/max/mean wall-time summaries. `--runs=N` accepts an integer from 1 to 20. The default is three runs.

Each instrumented operation resets public TypeScript timing, retrieves a baseline, measures wall time with `performance.now()`, and differences the public timing totals around the operation. The report includes request counts, round-trip/server/transport time, IPC bytes, fetched/materialized node counts, process memory, and matching native-process RSS. Session creation has wall-time and memory samples only because its timing API is not available until creation finishes.

The probe checks semantic results rather than timing empty calls. It also tracks newly appearing `tsc --api --async` PIDs and fails if any owned PID remains after `dispose()`. All six eager/lazy scenarios in the reported run ended with `remainingOwnedNativePids: []`.

## Environment and fixture

The measurements below come from three consecutive runs on 2026-11-18 UTC:

- Node.js `v26.12.1`, TypeScript `7.1.0-beta`.
- macOS on arm64, Apple M4 Pro, 14 logical CPUs, 48 GiB RAM.
- `tests/fixtures/webcomponents` at revision `3e6989e8e1bee8d6ad38401dccbf016c9b09fc8a`, with a clean fixture working tree.
- One retained snapshot, one session at a time, no concurrent benchmark operations.
- The overlay changes `src/current-lit-element.ts` in memory and then removes it; the fixture on disk is not edited.

The warm-cache and member-type results describe this fixture and operation sequence. They are not claims about every component or project shape.

## Wall-time spread

Values are milliseconds across three runs.

| Operation                                |     Min |  Median |     Max |
| ---------------------------------------- | ------: | ------: | ------: |
| Eager create session                     | 135.634 | 137.847 | 165.004 |
| Eager cold collect                       | 723.348 | 745.545 | 786.596 |
| Eager warm cached collect                |   0.035 |   0.071 |   0.073 |
| Eager member type from collected record  |   0.039 |   0.105 |   0.119 |
| Eager overlay update                     | 146.086 | 154.656 | 156.048 |
| Eager overlay removal                    | 213.123 | 216.561 | 219.836 |
| Lazy create session (configuration only) |  26.099 |  27.368 |  28.282 |
| Lazy cold scoped collect                 | 282.625 | 290.989 | 293.527 |
| Lazy warm cached collect                 |   0.068 |   0.087 |   0.091 |
| Lazy warm repeated scope collection      |  37.482 |  40.529 |  40.674 |
| Lazy cold enrichment of one component    | 250.282 | 252.507 | 253.586 |
| Lazy first member-type query             |   0.739 |   0.866 |   0.946 |
| Lazy repeated member-type query          |   0.648 |   0.714 |   0.751 |
| Lazy materialize enriched types          |   5.818 |   5.990 |   6.569 |
| Lazy overlay update                      | 147.463 | 153.378 | 155.856 |
| Lazy overlay removal                     | 221.775 | 224.190 | 224.481 |

Warm cached `collect()` made zero operation requests in both modes. A repeated lazy `collectScope()` is not the same cache path: it still builds a successor snapshot and assembled view. Likewise, a repeated lazy member-type query still delegates to the checker; it is not a memoized string lookup.

Overlay removal restores disk-backed content from a fresh program snapshot. The disk-backed project-reference regression in `packages/cem-analyzer-ts7/test/project-references.test.ts` shows why removal must not reuse the previous native snapshot: on the pinned TypeScript version, successive disk overlays followed by removal could leave the removed overlay's source text in the incremental snapshot. The additional requests and latency in the removal rows are therefore intentional correctness trade-offs, not a claim that removal is incremental.

## IPC and node measurements

The request counts were stable across the three runs. Received bytes are maximum observed values; MiB means 2^20 bytes.

| Operation                           | Requests |    Received | Materialized nodes |
| ----------------------------------- | -------: | ----------: | -----------------: |
| Eager cold collect                  |    6,595 |   30.42 MiB |                801 |
| Eager overlay update                |    1,041 |    3.58 MiB |                 49 |
| Eager overlay removal               |    1,439 |    6.01 MiB |                  0 |
| Lazy cold scoped collect            |    1,353 |   16.55 MiB |             37,030 |
| Lazy warm repeated scope collection |       31 |    0.32 MiB |                  0 |
| Lazy cold enrichment                |    2,441 |    4.43 MiB |                498 |
| Lazy member-type query, either call |        5 | 1,439 bytes |                  0 |
| Lazy materialize enriched types     |       58 |   15.45 KiB |                  0 |
| Lazy overlay update                 |      931 |    3.78 MiB |                 49 |
| Lazy overlay removal                |    1,327 |    5.76 MiB |                  0 |

Retrieving timing itself performs protocol requests. Reset and baseline retrieval precede each measured operation, and the emitted values are deltas between the baseline and post-operation public snapshots. Consequently, zero requests for warm cached collection describes the operation delta, not an absence of instrumentation traffic overall.

## Memory observations and attribution

The following are absolute post-operation ranges in decimal MB (1,000,000 bytes), not retained-size estimates. Heap values vary with ordinary garbage collection; no GC was forced.

| Point                          | Probe heap used | Matching native RSS |
| ------------------------------ | --------------: | ------------------: |
| Eager after creation           |    19.3–58.3 MB |        86.4–94.5 MB |
| Eager after cold collect       |    30.1–48.2 MB |      161.5–174.0 MB |
| Eager after overlay removal    |    36.1–64.3 MB |      163.1–175.3 MB |
| Lazy after creation            |    36.6–64.9 MB |        52.7–53.5 MB |
| Lazy after cold scoped collect |    29.6–57.2 MB |      176.3–190.5 MB |
| Lazy after overlay removal     |    30.0–63.2 MB |      208.6–209.1 MB |

`process.memoryUsage()` describes the whole probe process, not exact bytes owned by a registry. Native RSS is the aggregate for processes whose command matches `tsc --api --async`; the public spawned client exposes no supported per-session process identity. Process-name matching can include unrelated sessions and must not be used for per-registry attribution in the extension. The isolated probe uses before/after PID differences only to verify its own cleanup.

The extension's verbose/debug logs instead combine logical registry counts and overlay bytes with explicitly labelled shared Extension Host heap/RSS. Normal logging performs none of these measurements. See the registry invariants in `docs/component-registry.md` and the executable logging scenarios in `packages/vscode-extension/src/test/logging.test.ts`.

## Preliminary non-gating budgets

These budgets are deliberately loose regression-detection targets for this exact fixture and environment. They are not CI thresholds, support guarantees, or hardware-independent acceptance criteria.

| Operation group                     | Wall-time budget |       Request budget | Received-byte budget |
| ----------------------------------- | ---------------: | -------------------: | -------------------: |
| Eager cold collect                  |         1,000 ms |                7,000 |               34 MiB |
| Lazy cold scoped collect            |           375 ms |                1,500 |               18 MiB |
| Warm cached collect, either mode    |             5 ms | 0 operation requests |    0 operation bytes |
| Lazy warm repeated scope collection |            75 ms |                   50 |              0.5 MiB |
| Lazy cold enrichment                |           350 ms |                2,600 |                5 MiB |
| Lazy member-type query              |             5 ms |                   10 |                4 KiB |
| Lazy type materialization           |            15 ms |                   75 |               32 KiB |
| Overlay update, either mode         |           250 ms |                1,200 |                5 MiB |
| Overlay removal, either mode        |           350 ms |                1,600 |                7 MiB |

For this fixture, use 100 MB whole-probe heap after cold collection and 256 MB aggregate matching native RSS after any measured operation as preliminary memory observation budgets. These values are intentionally above the observed spread and are not per-registry limits. The newer host measurements in #26 use separate process attribution. Adaptive residency remains an open question.

## Template-analysis probe

The opt-in `openspec/changes/add-lit-template-property-analysis/probes/template-analysis.mjs` probe measures the legacy counter fixture on the pinned runtime. Reproduce it after `pnpm --dir tests/fixtures/legacy install --frozen-lockfile` and `pnpm build` by running `node openspec/changes/add-lit-template-property-analysis/probes/template-analysis.mjs`.

A single run on 2026-12-09 with Node.js v26.12.1 on macOS arm64 recorded:

| Work                                      |  Wall time | TS7 requests | Bytes received |
| ----------------------------------------- | ---------: | -----------: | -------------: |
| Tagged-template extraction, two templates |   1.854 ms |            7 |          6,197 |
| Virtual documents and parse5, two records |   0.426 ms |            0 |              0 |
| Cold eager analysis                       | 219.986 ms |        1,531 |     14,636,490 |
| Repeated analysis                         |   0.992 ms |            8 |          3,832 |
| Hover after repeated analysis             |   0.150 ms |            0 |              0 |

Cold eager analysis includes initial registry collection and therefore is not a warm-template measurement. The repeated analysis reuses the immutable document but rechecks current semantics; the following hover reuses the current analysis without re-extraction. The normal-mode control produced the expected diagnostic with zero `getTimingInfo` retrievals. These values are one small-fixture record, not representative-project evidence or new budgets; they establish no performance gate.

### Review-remediation microbenchmarks

Independent review reproductions were rerun on 2026-12-13 with Node.js v26.12.1 on macOS arm64. The before column is the reviewed `b7cd441` implementation; the after column is the remediated implementation. Wall times are medians of the same synthetic harness, not representative-project budgets.

| Scenario                                                    |       Before |      After |
| ----------------------------------------------------------- | -----------: | ---------: |
| 120 adjacent interpolations, document construction          |    72.586 ms |   0.197 ms |
| 800 repeated child elements, document construction          |    92.030 ms |   1.809 ms |
| 1,600 property elements, document construction              |    31.746 ms |   6.336 ms |
| 200 templates sharing `html`, warm extraction               | 401 requests | 3 requests |
| Same eager input, repeated analysis                         | 403 requests | 6 requests |
| Same lazy input, repeated analysis                          | 406 requests | 8 requests |
| First exact-range query among 10,000 unrelated declarations |     9.729 ms |   0.469 ms |
| Node heap delta for that exact-range query                  |    3.278 MiB |  0.003 MiB |

The parser changes bound fallback recovery to the current start tag and use ordered mapping/owner lookups. Extraction caches tag-resolution promises and registers already discovered expression nodes for exact-range queries. `packages/cem-analyzer-ts7/test/template-session.test.ts` pins the constant three-request repeated-tag case. Memory deltas describe the whole Node process after forced garbage collection and do not prove exact ownership or leak absence.

### Follow-up lexical-scanner and handle-store checks

The 2026-12-13 follow-up review exposed prefix recovery and repeated-handle cases not covered by the first remediation table. The same runtime and measurement conventions apply. Prefix values are medians of five runs after warmup; the before values are from the follow-up report and the after values are from the lexical-scanner implementation.

| 120 adjacent interpolations     |    Before |    After |
| ------------------------------- | --------: | -------: |
| Plain text                      |  0.235 ms | 0.175 ms |
| Inside `<!-- … -->`             | 74.217 ms | 0.195 ms |
| After an unfinished `<div `     | 76.216 ms | 0.307 ms |
| After ordinary text `<p>1 < 2 ` | 74.457 ms | 0.206 ms |

Repeated analysis of 200 identical event bindings with `retentionBound: 0` now keeps the expression-handle map constant: 83 entries in eager and 1 in lazy after 1, 100, and 200 analyses. Before interning, eager grew from 282 to 40,082 entries and lazy from 200 to 40,000. These are implementation-specific synthetic counts, not memory budgets or leak proof; they do not measure retention after session disposal.

### Third-review first-lazy and readonly checks

The third review measured a cold lazy analysis on the Material Web 2.5.0 fixture with one synthetic event binding. After membership validation and initial scope construction were combined, five fresh sessions produced a median cold analysis of about **290 ms and 1,364 RPC**, compared with **432 ms and 1,797 RPC** before the change. The measured `collectScope` stage accounted for 1,355 RPC; there was no separate validation snapshot. Warm analysis remained about 1 ms with 6 RPC in that probe. These values are fixture-specific observations, not latency or request budgets.

Computing the readonly flag once per collected member reduced cold eager collection on the same fixture from **6,944 to 6,619 RPC** in all three runs, matching the review's reuse experiment. A small regression in `packages/cem-analyzer-ts7/test/template-session.test.ts` pins one `isReadonlySymbol` request for one collected field rather than relying on wall time.

### Fourth-review closing-tag and cold-admission checks

Incremental RCDATA/RAWTEXT closing-tag matching also removed quadratic behavior on a long false closing candidate. The isolated scanner's median for 32,000 candidate characters fell from **43.635 ms to 0.195 ms**, while restoring `counter-element` as the following lexical tag. This is a synthetic scanner measurement, not an end-to-end latency budget.

Cold lazy admission now retains the initial configuration-root program for the first validation or scoped request. In the small import probe, validation fell from **73 RPC to 4 RPC** before the first extraction; the working scope is built from that retained program rather than from a second initial snapshot. Synchronous admission after initialization uses the complete program source-file set, including triple-slash references, without adding a module-graph scan.

### Fifth and sixth review checks

For scanner and cold-overlay changes, run `pnpm perf parser template edit lazy` before and after the change. For cold-scope ownership, queueing, and cancellation changes, run the complete `pnpm perf` set serially before and after. Compare terminal results in the task report rather than committing a new timing table. The deterministic cold-validation race is covered by `packages/cem-analyzer-ts7/test/template-session.test.ts`; concurrent extraction, reader ownership, atomic publication, cancellation, and disposal are covered by `packages/cem-analyzer-ts7/test/cold-lazy-concurrency.test.ts`.

### Typing in a component method

Run `pnpm perf editor-typing` with the [editor prerequisites](../.agents/docs/performance.md#optional-host-and-memory-scenarios). Use the same driver for both revisions. Each of five isolated profiles opens one render method with an unchanged global tag map and a packaged JS dependency. The fixture checks the control diagnostic and a recovered attribute alias, then inserts and removes one letter in a tag and an event. Each edit must produce the expected item kind, spelling, insertion and current replacement range. The endpoint is the provider response. Widget rendering is outside the measurement.

The report separates open-to-diagnostic time, edits by kind and unchanged requests. A sixth instrumented process observes index passes, edge checks, class collection, the identity of the enriched control component and supplemental JS parses. Decoded source counts and bytes include repeated transfers. The full client traffic also includes other requests. Stable project checks can still require TS7 resolution calls.
