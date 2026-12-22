## Context

The measurements for [#26](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/26) build on the root parity test and isolated Native Preview drivers. The existing runner measures standalone and consumer core sessions and includes a synthetic Material Web dashboard.

## Goals / Non-Goals

Provide a repeatable local evidence path. Keep baselines out of the checkout, keep budgets advisory and leave production scheduling, CLI behavior and analysis untouched.

## Decisions

1. The extension records actual Problems on distinct saved tags. The root test owns CLI execution and compares all fields. Reuse the referenced component and live cancellation races. A checker probe distinguishes local type factory nodes from project-owned syntax.
2. Keep host benchmarks explicit. Run five fresh processes or profiles serially. Prime each warm operation and sample twenty calls. Reuse the median of session medians, MAD and pooled nearest-rank p95. Do not mix instrumentation into latency trials.
3. Alternate CLI configuration order. Use the same input, compiler options and base directory. Validate output before accepting a trial. The editor driver uses real commands and diagnostic events. Count debounce and synchronization in edit latency. Keep setup and installation outside startup.
4. Use temporary TS7 timing directories and correlate the client dump with its process and transport. Treat serialized payload sizes as estimates. Check owned process cleanup, label shared process samples and retain null for unavailable observations. Core deltas stay distinct from host totals.

## Risks / Trade-offs

The pinned editor archive is platform-specific. Shared native preview memory and server timings can be unavailable. A missing result or an invalid trial must fail explicitly. Multiple fresh profiles cost time, so plain `pnpm perf` keeps its existing scope. Keep run-specific evidence and limits in #26.
