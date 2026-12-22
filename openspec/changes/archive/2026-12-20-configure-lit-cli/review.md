# Review: configure-lit-cli

Date: 2026-12-20
Base: `3202b35` plus the reviewed working-tree artifacts
Issue: [#7](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/7)
Stage: specification and implementation review

## Overall verdict

**No blocking findings remain in the reviewed specifications or implementation.** The three specification findings and all three subsequent implementation findings are resolved and verified against their original reproductions. The proposal covers the requested CLI configuration, reporting, standalone packaging and migration scope, and the implementation preserves the accepted package boundaries. The default one-batch path, shared TS7 session, explicit incomplete-coverage policy, fail-fast metadata scope and prohibition on plugin or configuration-code execution are present. Focused regressions and the full workspace validation pass on the final reviewed diff.

## Blocking findings

### 1. Dynamic values for configured finite sets conflict with the accepted finite-target contract

`specs/lit-binding-rules/spec.md:48-50` requires a dynamic value with insufficient evidence for a configured finite set to retain an explicit incomplete check. It does not say whether `no-incompatible-type-binding` is also emitted, which inputs count as insufficient, or how this differs from the accepted `Default string and finite values` scenario in `openspec/specs/lit-binding-rules/spec.md:142-146`, where a broad string expression fails against a finite target. The current shared implementation likewise classifies a broad dynamic value against `keywords` as an incompatible value in `packages/analyzer-core/src/template/rules/no-incompatible-type-binding/rule.ts:15-27`, without creating an analysis issue in `packages/analyzer-core/src/template/semantics/attributes.ts:138-165`.

An implementation could therefore add a duplicate issue, replace the established diagnostic, or preserve the diagnostic without the newly required issue. These choices produce different reports and different `--fail-on-incomplete` statuses.

**Required resolution:** define the outcome separately for at least a broad `string`, a union of allowed and disallowed literals, and an opaque expression or directive. State whether each produces a diagnostic, an issue, or both, and preserve the accepted broad-string behavior unless an intentional change and its reason are added to the design. Add direct-core and CLI regressions for the same inputs, including exit status with and without `--fail-on-incomplete`.

**Resolution — verified:** the finite-value matrix in `specs/cli-diagnostics/spec.md:219-230` and `specs/lit-binding-rules/spec.md:66-72` now defines every outcome. `design.md:49` preserves the broad-string diagnostic and independent opaque-output issue. The direct-core and CLI matrix tests passed in both discovery modes.

### 2. Tag-local versus global value merging is ambiguous and may diverge from legacy

`specs/lit-binding-rules/spec.md:35-44` says that tag-local definitions take precedence over globals, while same-scope conflicting lists form a union and an unconstrained same-scope definition prevents a closed list. It does not define a tag-local/global collision. “Precedence” can mean local shadowing or deterministic ordering before a cross-scope union.

The pinned legacy implementation merges all applicable tag-local and global attributes and unions their types in `.upstream/lit-analyzer/packages/lit-analyzer/src/lib/analyze/store/html-store/html-data-source-merged.ts:363-375,436-484`; it does not simply discard the global definition. This affects both accepted values and coverage. For example, with global `tone` allowing `dark` and button-local `tone` allowing `light`, local shadowing rejects `dark`, whereas legacy-style merging accepts it.

**Required resolution:** specify the cross-scope collision rule, including finite/finite and finite/unconstrained pairs and interactions with stronger platform or component evidence. Add regressions with conflicting global and tag-local definitions on the same attribute, plus an unrelated-element control. If local shadowing is intentional, record the legacy difference and its observable consequence in the migration requirements.

**Resolution — verified:** `design.md:47` and the added merge scenarios require legacy-style union across applicable scopes, with any unrestricted text entry opening the list. `packages/analyzer-core/src/template/semantics/html-data.ts:21-27,68-72` implements order-independent merging. The global/local, open/finite, reversed-order, unrelated-element and stronger-evidence tests passed.

### 3. Report alias protection does not clearly cover every configuration input

`specs/cli-diagnostics/spec.md:274-278` rejects a destination aliasing a selected input or configuration file, and `design.md:55` requires atomic replacement. The selected project can additionally read inherited tsconfig files and external `customHtmlData` JSON files. The wording does not explicitly protect those inputs. A successful `--out-file` pointing at a base config or HTML data file could therefore replace configuration that was just read, causing data loss and changing subsequent runs.

**Required resolution:** define “configuration file” to include the selected tsconfig, every resolved base config and every external HTML data file, and reject aliases before publishing. Reuse canonical file identity checks for direct paths, symlinks and hard links where supported. Add installed-CLI regressions proving that each aliased destination returns 2 and preserves the original bytes, while a non-aliased report still replaces atomically.

**Resolution — verified:** the protection scenario now names every input category, including overridden bases and fail-fast-skipped sources. `packages/analyzer-cli/src/config.ts:30-35` and `html-data.ts:91-100` register configuration inputs, `analysis.ts:50-52` retains the full selection, and `output.ts:20-43,45-60` compares normalized, canonical and physical identities before writing and replacement. The direct, normalized, symlink, linked-parent, hard-link and changed-destination packaging checks passed with original bytes and links preserved.

## Legacy comparison and intentional differences

- Quiet-mode warning accounting is deliberately corrected: legacy filters warnings before warning-budget accounting in `.upstream/lit-analyzer/packages/lit-analyzer/src/lib/cli/analyze-command.ts:104-128`, while this change counts post-suppression warnings before presentation filtering. The reason and observable effect are documented in `design.md:51-55`.
- Atomic replacement intentionally corrects legacy truncate/append behavior in the same legacy file at `:15-20,82-86`. Stdout/stderr separation, dash-separated operational flags, explicit unsupported-setting failures and independent incomplete-coverage enforcement are also clearly distinguished.
- The new case-sensitive event-name behavior is a sensible correction to legacy lowercasing in `.upstream/lit-analyzer/packages/lit-analyzer/src/lib/analyze/store/html-store/html-data-source.ts:60-63` and `default-analyzer-html-store.ts:77-86`. The migration guide should include its concrete `@ready` versus `@Ready` consequence under the general intentional-difference requirement.

## Architecture, performance and security notes

- Configuration and operational policy remain in `analyzer-cli`; normalized vocabulary and rule decisions remain in `analyzer-core`. Discovery, editor settings and plugin execution stay outside the change, consistent with `.agents/docs/architecture.md` and `docs/architecture.md`.
- The ordinary path retains one project and one batch. Configuration and HTML data are normalized once, fail-fast reuses one admitted scope, and tasks require paired measurements without adding a checker or later template passes.
- Data-only configuration resolution, rejection of remote HTML data, no plugin loading and no configuration-code execution provide an appropriate security boundary. The report-alias gap identified during specification review was resolved and verified through the packed CLI.

## Validation

- `pnpm exec openspec validate configure-lit-cli --strict` — passed.
- Compared all four deltas with issue #7, the accepted `cli-diagnostics`, `lit-binding-rules`, `package-testing` and `parity-reporting` specifications, current core/CLI boundaries and the pinned legacy revision `a518bf7c84ac338a7e8ab3db9dad006c06144426`.
- Performance tests were not run, as permitted by the user. This was a specification review; no implementation behavior is claimed.

## Implementation findings (resolved)

### 4. Custom HTML choices incorrectly fold value casing

`packages/analyzer-core/src/template/semantics/html-data.ts:49-50` lowercases every configured choice. The shared `acceptsText` path also lowercases source text for every `keywords` target in `packages/analyzer-core/src/template/rules/no-incompatible-type-binding/rule.ts:115-128`. This conflates built-in ASCII-case-insensitive HTML keywords with legacy custom-data string literals, which are case-sensitive.

A public-CLI probe configured global `tone` with only `dark` and checked `<button tone="Dark">` plus `<button tone="other">`. The pinned legacy command reported both values as incompatible. The TS7 CLI reported only `other`; `Dark` was accepted. No intentional difference is documented in the design, core guide or migration guide.

**Required fix:** preserve configured custom choices exactly and apply case folding only to the built-in keyword families whose HTML semantics require it. Add eager and lazy core regressions for static text and expression literals with `dark`, `Dark` and `other`, and a CLI comparison against the pinned legacy command. Document the case policy in the core and CLI guides.

**Resolution — verified:** `html-data.ts:49-51` now retains the caller's exact choices. Built-in platform targets alone set `asciiCaseInsensitive` in `targets.ts:93-112`, and `no-incompatible-type-binding/rule.ts:121-125` performs ASCII-only folding only for those targets. The core and CLI guides document the distinction. The new eager/lazy static and expression tests and the pinned-legacy comparison passed. Repeating the original probe now produces two incompatibilities, for `Dark` and `other`, matching legacy.

### 5. Custom data erases unresolved component-attribute coverage

In `packages/analyzer-core/src/template/semantics/targets.ts:355-374`, a matching custom attribute is returned before incomplete component attribute coverage is considered. The precedence check excludes only `disabled` and `explicit` member configurations; an `unresolved` configuration for the same member is not excluded. Custom data therefore supplies a concrete String conversion and finite constraint where the accepted contract requires incomplete evidence.

A public-CLI probe used a registered component with `static properties={mode: options}` and an unresolved referenced `options` object:

- Without custom data, `<x-box mode="dark">` reported `unknown-template-member` and exited 1 with `--fail-on-incomplete`.
- With custom global `mode` allowing `dark`, the same binding produced no diagnostic or issue and exited 0 under the same policy.

This violates the accepted `A component has incomplete attribute coverage` requirement and the new requirement that stronger component evidence retain priority. It can make strict CI pass after a required component check was lost.

**Required fix:** preserve the component's unavailable conversion and coverage outcome for a matching unresolved member. Custom positive evidence may resolve an independent unknown-name check, but must not manufacture a verified component conversion. Add eager and lazy regressions for unresolved referenced options with and without matching custom data, including finite and `v` entries, and assert CLI status with `--fail-on-incomplete`.

**Resolution — verified:** `targets.ts:357-377` now excludes `unresolved` member configurations from the custom-data shortcut and returns `unavailable` while component attribute coverage remains incomplete. The eager/lazy tests cover absent, finite, alternate finite and `v` data with identical issues. The CLI regression checks both coverage policies. Repeating the original probe with custom `mode="dark"` now retains `unknown-template-member` and exits 1 with `--fail-on-incomplete`.

### 6. An unresolved `extends` silently drops inherited analyzer settings

`packages/analyzer-cli/src/config.ts:59-64` visits a base only when `basePath` returns a path. A missing relative file, unresolved package or unmatched package export is otherwise ignored, so analysis proceeds with defaults or a later base. This is an analyzer-configuration resolution failure, not an unrelated recoverable compiler diagnostic under the accepted project-selection contract.

A public-CLI probe with `"extends":"./missing.json"` completed ordinary template analysis with an empty stderr. The missing base and possible loss of strict rules, suppression or HTML constraints were not reported. In a clean fixture this can produce a successful CI result from an unintended configuration.

**Required fix:** fail with status 2 before template work when any declared relative or package base cannot be resolved, identifying the reference and declaring config. Add relative and package regressions, including an ordered-base case, and verify that unrelated recoverable TypeScript diagnostics retain their existing behavior.

**Resolution — verified:** `config.ts:59-77` now rejects invalid or unresolved references with the declaring file and reference. Tests cover direct relative and package misses, nested and ordered bases, unexported subpaths, report preservation and no session creation. The existing recoverable-compiler-diagnostic tests still pass. Repeating the original `./missing.json` probe now returns status 2 with an actionable `extends` error and no report.

## Implementation review notes

- The ordinary CLI path still calls one ordered `analyzeFiles` batch. Fail-fast validates the full selection, admits its shared scope before single-file checks, buffers results and stops only at a file boundary. The regression with a registration supplied by the last file passed, including report-prefix equality and exactly-once disposal.
- Configuration normalization keeps aliases and CLI policy in `analyzer-cli`; core receives only serializable rule, language and vocabulary options. No second checker, editor dependency, plugin execution or remote HTML-data fetch was introduced.
- Warning counts are computed before quiet filtering, coverage issues remain independent, disabled analysis avoids selection, and report publication follows registry disposal. Output replacement and protected-input checks passed in the packed consumer.
- The installed executable used inherited JSONC settings and local HTML data without loading the unrelated plugin. CI statuses, Markdown output, debug stderr routing and failure preservation passed.

## Implementation validation

Passed on the reviewed working tree:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` (10 items).
- `node --test packages/analyzer-cli/test/project.test.ts tests/lit-rules.test.ts tests/legacy-cli-baseline.test.ts` — 80 tests passed.
- Full `pnpm test` with the checksum-verified pinned Native Preview archive — all smoke, baseline, discovery, registry, packaging and e2e suites passed, including the offline installed CLI, installed VSIX and real Extension Development Host scenarios. The legacy baseline retained its three established skips.
- Separate public-CLI probes established findings 4, 5 and 6 above; these cases were absent from the committed regression suite at that review.

Re-review after the fixes:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, and `pnpm exec openspec validate --all --strict` (10 items) — passed.
- The focused command above now runs 87 tests, all passing, including exact-casing, unresolved-component and unresolved-extends regressions.
- Repeating all three original public-CLI probes passed with the expected legacy-compatible diagnostics, preserved coverage and status 2 for the missing base.
- Full `pnpm test` with a freshly downloaded checksum-verified Native Preview archive — all smoke, baseline, discovery, registry, packaging and e2e suites passed, including the offline installed CLI, installed VSIX and real Extension Development Host scenarios. The legacy baseline retained its three established skips.

No new merge blockers or follow-up findings were identified in the fix diff.

Performance benchmarks were not run because the user explicitly made them optional. No runtime timing conclusion is claimed. Only this review artifact was edited by the reviewer; temporary probe projects and the downloaded archive were removed.
