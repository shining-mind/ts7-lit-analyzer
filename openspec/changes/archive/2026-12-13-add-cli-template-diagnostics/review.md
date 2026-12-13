# CLI implementation review

Date: 2026-12-13

## Verdict

**Request changes:** one functional file-selection issue remains. The rest of the implementation follows the updated design and passed the standard validation set.

## Findings

### [P2] Recursive selection silently skips dotfiles

`packages/analyzer-cli/src/selection.ts:53` calls `glob()` without handling entries whose names start with a dot. With the current Node 26 defaults, recursive expansion omits those files and directories.

This conflicts with the recursive project-owned source selection contract in `specs/cli-diagnostics/spec.md` and can produce a false successful check.

Reproduced with `.hidden/bad.ts` explicitly listed in `tsconfig.files` and containing an incompatible binding:

```text
ts7-lit-analyzer
→ Checked 2 files. 0 errors.
→ exit 0

ts7-lit-analyzer .hidden/bad.ts
→ .hidden/bad.ts:3:24–3:29 ... no-incompatible-type-binding
→ Checked 1 file. 1 error.
→ exit 1
```

The file belongs to the TypeScript program and direct analysis reports the error, but default invocation never submits it for analysis.

Recursive traversal must include dotfiles, with regression coverage for no-input and `.` invocation. If excluding hidden files is intentional, the exclusion must instead be explicit in the specification and README; neither currently documents it.

### Minor documentation cleanup

`README.md` still says that installation and usage instructions will be added when working artifacts exist, immediately before the new `Check Lit templates` section. Remove or update that stale sentence.

## Verified behavior

The implementation uses the public core API, one lazy registry session, batched scope admission, sequential per-file analysis, UTF-16 ranges, separate diagnostics and coverage issues, and awaited disposal on success and failure.

Checks passed:

- CLI smoke suite: 13/13 tests.
- Full `pnpm test`, including standalone packaging and 23 real Extension Development Host tests.
- `pnpm typecheck`.
- `pnpm lint`.
- `pnpm format:check`.
- `pnpm exec openspec validate --all --strict`.
- `git diff --check`.

The existing suites do not cover the dotfile-selection case above. No implementation files were changed during review.

## Implementation follow-up (2026-12-13)

The original P2 reproduced before the fix. In the new regression fixture, explicit inputs reported two errors across three files. Default selection returned 0 after checking only the visible file.

- `selection.ts` now enumerates directory inputs with `readdir`, including dotfiles and hidden subdirectories. It skips nested dependency and version control trees, avoids following directory symlinks and still validates membership through the registry. Caller-supplied glob patterns retain Node.js matching rules.
- `packages/analyzer-cli/test/project.test.ts` checks equivalent reports and exit 1 for no inputs, `.` and explicit files. It also checks a named directory, a hidden non-member and pruning inside hidden directories.
- The README now documents directory selection and removes the obsolete promise of future usage instructions.

Run `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke` to reproduce the regression checks.

After the fix, all 14 CLI tests passed. The full `pnpm test` run passed, including standalone installation and 23 Extension Development Host tests. Three previously skipped legacy cases remained skipped. Type checking, lint, formatting, strict OpenSpec validation and `git diff --check` passed.
