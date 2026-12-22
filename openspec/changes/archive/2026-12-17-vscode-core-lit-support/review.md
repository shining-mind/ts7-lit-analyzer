# Review: vscode-core-lit-support

- Date: 2026-12-17
- Base: `5391917`
- Issue: [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8)
- Specification review: **Pass — both previous findings resolved**
- Implementation review: **Pass — previous merge blockers resolved**

## Scope and compatibility

Reviewed the proposal, design, tasks and all six deltas against every acceptance criterion in issue #8, the accepted `vscode-lit-analysis`, `lit-template-analysis`, `ts7-component-discovery`, `component-registry`, `editor-host-orchestration` and `package-testing` requirements, the active #70 and #71 deltas, and the pinned legacy completion implementation.

The plan otherwise covers the milestone coherently: installed HTML/CSS grammars with attribution, TypeScript expression coexistence, all completion families, exact hover signatures and bounded alias expansion, identifier-only definition selections, CLI/Problems parity, ordered #49 batches, bounded warm per-file reuse, and final-generation publication under #70/#71 freshness and cancellation rules. Package boundaries remain correct, native handles stay out of public results, offline data and documentation are treated as untrusted, and production performance controls distinguish real checks from wrappers and retries.

The native `PointerEvent` distinction, lexical highlighting limits, lack of declaration-map navigation and bounded cache are documented. No implementation claims were reviewed.

## Blocking findings

### 1. Literal completion silently drops legacy primitive literal values

`design.md:33` limits value candidates to finite proven **string** choices. The `Value and slot evidence` scenario in `specs/lit-template-analysis/spec.md:38-42` likewise recognizes only a finite string union. Issue #8 requires literal-value completion without narrowing it to strings, and no intentional compatibility difference is documented.

The pinned legacy implementation is broader: [`completionsForHtmlAttrValues`](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/document-analyzer/html/completion/completions-for-html-attr-values.ts#L38-L63) filters union and enum constituents with `isSimpleTypeLiteral` and inserts each `value.toString()`. In the pinned `ts-simple-type` contract that predicate includes number and boolean literals as well as strings. Consequently, a component with a proven numeric mapping and `level: 1 | 2`, or a boolean-valued ordinary attribute, loses existing completion behavior under the proposed contract.

**Required resolution:** either support the applicable finite primitive literal and enum values with checker evidence and proven conversion semantics, or explicitly amend the issue scope and document the legacy deviation. Do not describe string-only completion as satisfying the unqualified #8 literal-value criterion.

**Regression cases:** cover direct and aliased numeric and boolean unions, string and numeric enum members, valid ordinary versus toggle attribute contexts, and unknown converters. Verify the offered values and their accepted edits in core and the real Extension Host. If a narrower scope is intentionally chosen, assert and document the omitted families instead.

**Resolution — verified 2026-12-17:** `design.md:35-39` now requires checker-backed string, finite number and boolean literals and string/numeric enum values with proven inbound conversion. The implementation in `markup-features.ts:35-62` follows that contract, including the intentional Lit Boolean presence correction. Core tests and the visible Extension Host verified direct and aliased unions, duplicate-valued enums, exact accepted edits, conversions and safe omissions.

### 2. Literal insertion has no source-encoding or safe-rejection contract

`design.md:31` defines only the replacement span. The completion scenarios at `specs/lit-template-analysis/spec.md:9-13` and `specs/vscode-lit-analysis/spec.md:46-49` use simple values such as `small` and `header`; tasks 5.1 and 5.4 mention escapes and exact quoted replacement but never define how a literal's **inserted text** is encoded. Preserving text outside the range is insufficient when the value itself contains source delimiters.

A checker-provided string literal can contain a matching HTML quote, a backtick, `${`, a backslash, an HTML entity-like sequence or a line ending. Inserting its raw value can close the attribute or template, create an interpolation, change the cooked value or make the template invalid. The legacy implementation also inserts raw strings, so this is an inherited correctness risk rather than a documented intentional deviation that should be preserved automatically.

**Required resolution:** define context-correct encoding for both the TypeScript template raw text and the HTML attribute value, using the existing safe source-mapping rules. If a faithful representation cannot be proven, require the candidate to be omitted and document that limit. A candidate must never introduce a new expression, template delimiter or unintended attribute boundary.

**Regression cases:** apply completions for string literals containing double and single quotes, backticks, `${...}`, backslashes, entity-like text and CRLF through the actual editor command. Assert the complete resulting source, the resulting static/cooked value and the absence of newly created expressions or attributes. Also cover single-quoted and unquoted attributes, or explicitly require safe rejection there.

**Resolution — verified 2026-12-17:** `design.md:41-45` defines context-correct encoding and safe rejection. `markup-position.ts:90-100` separates decoded labels from source insertion text, and `markup-features.ts:175-195` projects each edit through the existing safeguards. Core tests and 26 visible editor acceptance checks passed for both quote styles and unquoted values, including quotes, backticks, `${x}`, backslashes, entities, CRLF and adjacent expressions. The parity matrix documents the intentional correction to unsafe legacy insertion.

## Validation

```text
pnpm exec openspec validate vscode-core-lit-support --strict
Change 'vscode-core-lit-support' is valid
```

Schema validation passed. The findings concern behavioral coverage and legacy compatibility, which schema validation does not check.

## Implementation review — 2026-12-17

### Merge blockers — resolved

#### 3. Custom event hover presents CEM documentation as a checker type

`packages/analyzer-core/src/template/markup-features.ts:373-376` assigns `custom.type?.text` to `typeText`; completion does the same at line 261. CEM `type.text` is display documentation, not semantic evidence. Discovery explicitly constructs event text from JSDoc or source spelling in `packages/cem-analyzer-ts7/src/discovery/jsdoc.ts:363-366` and `:424-429`; there is no checker-backed event reference on this result.

A controlled probe used an actual `new MouseEvent('click')` dispatch and documentation-only `@fires {DefinitelyWrong} click`. Hover returned `(event) @click: DefinitelyWrong`. This violates the accepted declaration-authority rule and the new `Target authority` requirement that documentation alone not establish a checker type. It also contradicts the core README's claim that descriptions supply no checker evidence.

**Fix:** carry checker-backed event payload evidence through discovery and resolve it in the same project, snapshot and adopted generation as the hover. Keep documentation separate. If only documentation exists, omit `typeText` while retaining the event and its description. The #8 `MouseEvent` fixture must obtain that type from real checker evidence, not only from the JSDoc tag.

**Regression cases:** make JSDoc disagree with an actual `MouseEvent` dispatch and verify that the checker type wins; also cover a documentation-only event with no semantic payload and an explicitly typed custom event. Run eager and lazy core tests and the real Extension Host so both completion detail and hover reject unverified type text.

**Resolution — verified 2026-12-17:** discovery now records source ranges for instance `this.dispatchEvent(new ...)` payloads, including inherited declarations, and invalidates them with their declaring files. `markup-features.ts:244-279` resolves those expressions through the current checker, requires a consistent `Event` payload and returns no type for missing, mixed, erroneous or unassignable evidence. Completion and hover share this path; CEM text remains documentation only.

The original probe now returns `(event) @click: MouseEvent` despite conflicting JSDoc. A documentation-only `@chosen` returns `(event) @chosen` with no `typeText` and retains its description. The expanded eager/lazy core suite covers typed custom events, conflicting documentation, mixed payloads, non-Event values and dispatch-type changes across snapshots. The real Extension Host passed the same checks in the standard suite.

#### 4. The installed native-tag assertion rejects VS Code's Markdown escaping

The standard `pnpm test` fails in `packages/vscode-extension/test/packaging/installed-driver.ts:94-100`, reproduced again by isolated `pnpm test:packaging`. The installed provider does return the correct native-tag hover and range. Its Markdown value is:

```text
(tag) button

The&nbsp;button&nbsp;element&nbsp;represents&nbsp;a&nbsp;button&nbsp;labeled&nbsp;by&nbsp;its&nbsp;contents.
```

`MarkdownString.appendText` in `packages/vscode-extension/src/host/providers.ts:118-119` encodes spaces as `&nbsp;`, while the assertion searches for the literal `button element`. This is a test defect, not missing production documentation, but the required standard suite is red.

**Fix:** normalize `&nbsp;` to spaces before matching the documentation, or assert a representation-aware expression without weakening the signature, range or documentation checks. Keep the installed VSIX native-tag case in the standard suite. Temporary probe logging was removed and is not part of the candidate diff.

**Resolution — verified 2026-12-17:** `installed-driver.ts:94-119` now normalizes `&nbsp;` and checks the `(tag) button` signature, complete documentation and exact source range. Isolated packaging and the complete standard suite both pass with the installed VSIX.

### Verified behavior

- Both specification findings are resolved in the current design and implementation, including primitive/enum choices and source-safe insertion. The visible Extension Host passed all 26 suggestion-acceptance cases; the normal hidden run reports this focus-dependent portion as skipped.
- Installed grammar scopes, attribution and offline data are packaged. Native tag documentation, TypeScript expression controls and the disconnected-SDK highlighting path passed in the installed VSIX.
- Exact class/member selections, alias expansion, native `PointerEvent`, CLI/Problems parity, independent projects, batch publication and bounded warm reuse passed their focused and real-host checks.
- `--matrix 1` and `--matrix 4` passed interactive enrichment, disk edits and reversal, both triggers, eviction and restart. The 90-test Extension Host suite, baseline, discovery, registry and the rest of E2E passed.

### Performance

`pnpm perf:compare --base 5391917c289bfc1b7568cc04cc89677602476785 template edit large large-edit large-member` completed six alternating pairs without correctness failures or counter growth. `large-member.updateAndQuery` changed by +2.884 ms (+1.51%); `large.firstAnalysis` by +1.432 ms (+0.29%). The small `template.hover` change of +0.0004 ms is below the 0.1 ms investigation threshold and its head p95 decreased.

The same production driver ran on an isolated base checkout and the candidate. Three-profile medians were:

- One consumer: first Problems 109.05 → 105.94 ms (-2.9%); shared edit 769.61 → 707.74 ms (-8.0%).
- Four consumers: first Problems 185.66 → 155.98 ms (-16.0%); shared edit 735.00 → 716.17 ms (-2.6%).

For four consumers the initial sequential path made seven rule passes on generations 3–6; the candidate made four on generation 3. Alternating warm property queries made four checks on base and zero on candidate. The instrumented whole-session request count changed from 601 to 535; source fetches changed from 362 to 413. Candidate one/four-consumer controls each produced one accepted publication and no independent-project work.

### Implementation validation

Final revalidation passed: `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, 26 focused core markup/batch tests, and the complete `pnpm test`, including smoke, baseline (162 legacy passes and three established skips), discovery, registry, packaging with the installed VSIX, and E2E. The visible markup driver and both functional matrices also passed. `pnpm exec openspec validate --all --strict` passed all 12 items and Prettier passed for this report.

After the event-evidence fix, a fresh six-pair `pnpm perf:compare --base 5391917c289bfc1b7568cc04cc89677602476785 template` completed without correctness failures or counter growth. `firstAnalysis` changed by -0.740 ms (-1.62%); the +0.0005 ms hover observation remained below the 0.1 ms investigation threshold. No further memory benchmark was run because the cache contract and its bounded eviction tests passed and the review found no retained-memory regression signal.

## Follow-up implementation review — 2026-12-17

Verdict: **Pass — no new findings**. PR #80 remained at reviewed commit `31619f2` on GitHub; this review covers the subsequent uncommitted working-tree changes.

### Scope and results

The follow-up changes add nested-template grammar recovery, source-backed JSDoc and event-dispatch navigation, URI-correct publication and model-drift recovery, and partial display of verified diagnostics without accepting the project view. The new OpenSpec scenarios document the intentional partial-display contract without weakening core or CLI validation.

No correctness, security or legacy-compatibility blocker was found. In particular:

- JSDoc targets preserve exact source names, binding kinds, nearest declaring owners and multiple equal-priority targets. Code declarations take precedence, anonymous classes use documented tags, slot values use only the direct parent, and unrelated receivers produce no links. A focused `@ignore`/`@internal` probe returned no definitions.
- Diagnostic conversion rejects invalid spans rather than clamping them. Partial output keeps valid sibling findings and input watches but cannot advance accepted revision, coverage history or provider eligibility. Captured URIs, not same-path virtual models, select publication targets. Missing or changed models reconcile through normal close/change/save handling without retrying unchanged work.
- Installed nested grammars retain host expressions and restore outer markup in all four source modes. Multiple definition links share one final freshness guard, including asynchronous target reads.

### Validation

Passed: `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `git diff --check`, the focused markup/JSDoc/metadata tests, and the complete `pnpm test`, including installed VSIX, packaging, baseline, discovery, registry and E2E. The previous visible suggestion-acceptance evidence remains applicable because insertion behavior did not change; the new grammar and navigation cases ran in the installed and development hosts.

`pnpm perf:compare --base 31619f2d1876a0c6458016a7975cd68123c99fe8 template edit large large-edit large-member` completed six alternating pairs without correctness failures or counter growth. `large.firstAnalysis` changed by +5.353 ms (+1.06%), `template.warmAnalysis` by +0.0094 ms (+1.81%), and `large-member.updateAndQuery` by +0.231 ms (+0.14%); no investigation threshold was crossed.

The production one/four-consumer control again proved one check per eligible file on one generation, one publication and zero warm checks. Its four-consumer whole-session request count was 458 versus 535 in the previous candidate run, and source fetches were 362 versus 413. No retained-memory regression signal was observed.
