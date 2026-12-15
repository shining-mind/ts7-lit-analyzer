# Research and legacy parity

## Establish the comparison

- Start with the [parity matrix](../../docs/parity.md), [pinned legacy fixture](../../tests/fixtures/legacy/) and [existing studies](../../docs/research/). For source-level checks, use the [upstream checkout](#upstream-checkout).
- Identify which layer supplies the observed behavior. Distinguish the analyzer, CLI, TypeScript plugin, editor extension and built-in editor services. For editor reports, capture the active SDK, provider, input, cursor position, expected range and actual target.
- Compare identical inputs and settings, including rule profiles. Record selected files separately from configured roots and imported dependencies. Normalize coordinates, binding kind and explicit Lit attribute aliases before comparing counts. Investigate unmatched diagnostics individually before calling them false positives or negatives.
- Port useful cases into focused regression tests. Verify expected behavior against Lit or TypeScript semantics. Update affected matrix rows with separate legacy and TS7 evidence, including gaps and intentional corrections.

## Upstream checkout

If `.upstream/lit-analyzer` is missing, run this from the project root:

```sh
git clone https://github.com/runem/lit-analyzer.git .upstream/lit-analyzer
```

Git ignores `.upstream/`. An existing clone can be linked at the same path. Use the [pinned revision](../../docs/parity.md#reproducible-baseline) for parity checks and record the exact commit for other studies. Fetch missing revisions as needed. Use `git show` or `git archive` to avoid changing a shared checkout.

## Preserve a reproducible study

- Keep project research in `docs/research/YYYY-MM-DD-<topic>.md`. Follow the [Material Web example](../../docs/research/2026-12-14-material-web-imports.md). Lead with the question and result. Include the revision, versions, method, exact commands from the repository root, supporting evidence, limitations and open questions.
- Put related scripts in the matching `YYYY-MM-DD-<topic>-probes/` directory. Prefer one readable `run.mjs` with named steps per study. Split out `compare.mjs` when comparison is independently useful. Keep unrelated experiments separate and exclude generated projects and raw dumps.
- Put repeatable performance scenarios in [tests/performance](../../tests/performance/) and document them in the [local measurement guide](./performance.md). Never check in a timing baseline.
- Reduce private examples to public, synthetic fixtures before sharing. Omit local paths, private package names, source text and raw logs from public artifacts. When an issue update is requested, check existing issues first, summarize the expected outcome and link the longer study.
