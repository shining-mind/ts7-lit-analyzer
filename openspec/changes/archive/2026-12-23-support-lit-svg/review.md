# Review: support-lit-svg

## Merge blockers

None.

## Follow-ups

### Document the intentional Boolean serialization policy for SVG attributes

**Location:** `packages/analyzer-core/src/template/semantics/targets.ts:368-383`

The project deliberately keeps the existing `no-boolean-in-attribute-binding` policy for ordinary SVG attributes. Although attributes such as `focusable` and `preserveAlpha` accept the text values `true` and `false`, dynamic Boolean values must be serialized explicitly rather than adding another implicit conversion to the type-checking logic.

Document this decision in the SVG guide and parity limitations. Prefer examples such as `focusable="false"`, `focusable=${String(value)}` or an explicit conditional string. A `?focusable` binding controls presence and is not universally equivalent to selecting the textual `true` or `false` value.

Add a focused regression case for `focusable=${false}` to pin the intentional diagnostic and its explicit-serialization guidance.

**Resolution — verified.** `docs/svg.md:45-49` and the SVG Boolean row in `docs/parity.md` document explicit text serialization and presence semantics. The rule tests cover static and explicitly serialized values, `focusable`, `preserveAlpha`, ARIA, presence, numeric and enumerated targets. `no-invalid-boolean-binding` separately rejects `?focusable`. Direct core probes confirmed the intended messages and no diagnostic for `focusable=${String(false)}`.

The related nested-fragment highlighting fix also verifies cleanly: tagged fragments use the XML grammar, both `path` names have valid tag scopes, interpolations retain host scopes and inline HTML resumes after the fragment. `syntaxes/NOTICE.md` describes the HTML/XML split accurately.

## Specification review

The delta specs validate with `pnpm exec openspec validate support-lit-svg --strict`. They cover canonical Lit identity, namespace transitions, missing DOM declarations, exact editing ranges, installed-editor behavior and the intentional difference from legacy SVG subtree skipping. No specification blocker was found.

## Validation evidence

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `git diff --check` passed.
- `pnpm test:baseline` passed: 314 rule tests, 330 TS7 integration tests and 162 upstream legacy tests; the three established upstream skips remain.
- `pnpm --filter ts7-lit-extension test:providers` passed on the second run, including SVG diagnostics, completion, hover and navigation. The first run timed out in the pre-existing `verifyStandaloneStyles` check before reaching the SVG additions.
- `pnpm --filter ts7-lit-extension package:vsix` and `pnpm --filter ts7-lit-extension test:installed` passed, including packaged SVG scopes and providers.
- `pnpm test:parity` passed, including the new CLI/VS Code SVG comparison.
- The strict Material Web production subset checked 219 files with none of the original 27 SVG unknown-element warnings. The separate 18 `for` warnings remain.
- `pnpm perf:compare --base HEAD template edit parser` showed no investigation-threshold regression. Notable paired changes were template first analysis +2.54%, warm analysis +0.11%, edit and analyze +2.41%, and parser cases below +3.59%; RPC and byte counters were unchanged. This compared ordinary HTML scenarios; SVG-specific before/after edit measurements were not independently verified.

## Re-review validation after tasks 3.4 and 3.5

- Build, typecheck, lint, formatting and `git diff --check` passed on the corrected revision.
- `pnpm test:baseline` passed: 328 rule tests, 330 TS7 integration tests and 162 upstream legacy tests; the three established upstream skips remain.
- The packaged VSIX passed all installed syntax and provider checks, including the two valid nested `path` scopes, interpolation scopes and return to inline HTML.
- `pnpm test:parity` passed on rerun. The preceding attempt hit the same pre-existing `verifyStandaloneStyles:982` timeout seen before these fixes, before the SVG checks.
- Repeated `pnpm perf:compare --base HEAD template edit parser` found no investigation-threshold regression. Template warm analysis changed +2.46%, edit and analyze -2.06%, and the largest parser median change was +4.27% with a +0.0038 ms absolute change; RPC and byte counters were unchanged. SVG-specific before/after edit measurements remain unverified.
