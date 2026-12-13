# Checker batching verification

Use the [local performance guide](../../../.agents/docs/performance.md). Run `pnpm perf:setup` before the first measurement. Compare `pnpm perf` on the same machine and fixtures before and after the implementation. Keep the same benchmark code on both revisions.

Compare the median cold total, warm median and p95, median absolute deviation, RPC count, bytes and fetched sources. Report the ratio of elapsed times separately for each operation. Repeat flagged scenarios. Report `large-edit` and `large-member` separately so that registration-only reuse cannot mask the cost of updating class semantics. Check discovery output equivalence and zero-RPC cached collection. Keep measurements in the task conversation.

Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm exec openspec validate --all --strict`. The targeted engine suite includes `test/collection-batching.test.ts`.
