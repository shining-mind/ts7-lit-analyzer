# Implementation review

Status: accepted.

## Findings

No open findings. All five findings from the previous review were verified as resolved through their original reproductions and the new regression tests in `tests/lit-rules.test.ts`.

- Native keyword sets reject invalid values by receiving element and attribute while preserving valid decoded text, expression alternatives and unrelated attribute vocabularies.
- `classMap` and `styleMap` now submit their string result to the receiving attribute conversion without losing placement diagnostics.
- Non-void native and custom elements using self-closing syntax report `no-unclosed-tag`; void elements, optional end tags and foreign elements retain their valid behavior.
- Invalid directive placement no longer suppresses independent unknown-property or unknown-attribute findings.
- Child rendering now follows the synchronous iterator protocol, including generators and custom iterables, while asynchronous, unknown, recursive and non-renderable outcomes remain incomplete.

## Validation performed

- All five original public-core API reproductions now produce the expected diagnostics or absence of coverage issues.
- Passed all 35 tests in `tests/lit-rules.test.ts`, including the six new regression tests.
- Passed: `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm exec openspec validate --all --strict`, and `git diff --check`.
- Passed: full `pnpm test`, including the real VS Code Extension Development Host and CLI/Problems parity.
- Repeated all nine standard performance scenarios. One warm-template investigation signal did not persist across two focused repetitions: the final warm median and p95 returned to the base range. No sustained threshold regression was found.
- The earlier base editor-benchmark `ETIMEDOUT` limitation remains; this rerun did not establish a new base/implementation editor-latency comparison.
