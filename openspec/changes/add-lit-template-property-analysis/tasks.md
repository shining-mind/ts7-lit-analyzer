# Tasks

## 1. TS7 tagged-template extraction

- [x] 1.1 Add a colocated probe for raw/cooked segments, expression ranges, direct/renamed/namespace/re-exported tags, unresolved aliases, `StaticValue` classification, boolean type predicates, event call signatures/`handleEvent`, and batched symbol/type operations on pinned TS7; verify its recorded output and update the research note with supported calls and limitations.
- [x] 1.2 Add serializable tagged-template contracts and engine extraction for requested project files; verify static, interpolated, multiple-expression, nested-template, no-live-handle, and no-user-code-execution engine tests pass.
- [x] 1.3 Resolve canonical tag declaration evidence through alias chains and expose extraction plus expression-type operations through the session; verify `lit`, `lit-html`, aliases, namespace access, renamed re-exports, unrelated `html`, static-html tag distinction, checker-backed `StaticValue` detection without literal expansion, opened `node_modules` rejection, and cancellation engine tests pass.

## 2. Virtual documents and Lit parts

- [x] 2.1 Add an eligible pinned parse5 8.x dependency to `analyzer-core` and update the lockfile; verify frozen installation, core build, and package import succeed without adding `lit-html` or another TypeScript runtime.
- [x] 2.2 Implement cooked virtual-text construction and segmented bidirectional UTF-16 mappings; verify unit tests for ordinary runs, escape families, unavailable cooked text, CRLF, non-BMP Unicode, line continuations, omitted segments, and reverse mapping kinds pass.
- [x] 2.3 Implement collision-resistant markers and parse5-backed immutable Lit template documents; verify tests for marker collisions, multiple interpolations, nested templates, case-sensitive properties, boolean/event binding names and ranges, static-template uncertainty, incomplete markup, mixed values, unsupported binding kinds, and implicit-node rejection pass.
- [x] 2.4 Document the virtual-document and mapping invariants in the core package guide; verify the guide distinguishes exact, enclosing, and boundary mappings and documents the internal-versus-public status of Lit's SSR helper accurately.

## 3. Local binding diagnostics and host-neutral features

- [x] 3.1 Forward tagged-template extraction and expression-type queries through `RegistrySession`; verify additive core session tests preserve existing registry behavior, snapshot validation, and cancellation.
- [x] 3.2 Implement the template-analysis facade, lazy scope/enrichment, checker-backed property assignability, and complete diagnostic contracts; verify the legacy counter fixture reports `no-incompatible-type-binding` at exact `count` ranges, accepts valid bindings, and handles unions and explicit `any` through real checker types.
- [x] 3.3 Add the local expression-only boolean-binding check with legacy `boolean | null | undefined` source and boolean target semantics; verify valid/invalid unions, exact ranges, explicit `any`, and documentation that Lit runtime itself accepts general truthy/falsy values.
- [x] 3.4 Add the local expression-only event-listener check using real call signatures and `handleEvent` member types; verify functions, listener objects, nullish values, explicit `any`, non-callable values, exact ranges, and unsupported mixed/directive shapes without claiming event payload checking.
- [x] 3.5 Implement explicit incomplete analysis for unknown components/members, unavailable types, static-value uncertainty, ordinary attributes, unsupported binding shapes, and parse uncertainty; verify these cases emit no fabricated binding diagnostic and preserve documented issue details.
- [x] 3.6 Implement serializable property completion, hover, and definition DTOs without host providers or transport; verify tests cover filtering existing properties, current type/documentation, inherited canonical declaration targets, exact origin ranges, and absent unknown targets, and document the new public surface in the core guide.

## 4. Snapshot, integration, and measurement evidence

- [x] 4.1 Add per-snapshot template caches and final cancellation/generation publication checks; verify deterministic tests reject cancelled and superseded runs, never mix semantic references, retain immutable prior results, reuse exactly unchanged documents across snapshots, rebuild changed or range-shifted documents, and rerun all semantic checks with current types.
- [x] 4.2 Add eager and lazy integration coverage for unsaved member-type updates and referenced-project output imports without generated declarations; verify only required components enrich, old results remain unchanged, closed project sources produce no consumer template results while supplying member semantics, and dependency render templates are not returned as consumer analysis.
- [x] 4.3 Add an opt-in instrumented extraction/analysis probe and concise measurements; verify it separates virtual-document/HTML work from TS7 request counts, confirms normal mode adds no timing retrieval, and records results without establishing representative-project budgets.

## 5. Documentation and final verification

- [x] 5.1 Update `docs/parity.md`, README status, and the TS7 research note with the implemented vertical slice, local-check versus rule-system boundary, static-literal and ordinary-attribute exclusions, boolean runtime distinction, and open-file/dependency-source boundaries; verify no text claims CLI/VS Code providers, delivery transport, general rule parity, native cancellation, event payload checking, or unsupported Lit behavior.
- [x] 5.2 Add `verification.md` mapping every delta scenario to named engine, core, integration, or probe evidence; verify all 11 requirements and every scenario are mapped and `openspec validate add-lit-template-property-analysis --strict` passes.
- [x] 5.3 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and the full `pnpm test`; verify all existing suites plus the new template tests pass, then inspect `git status` and remove only generated artifacts not required by the change.

## 6. Independent review remediation

- [x] 6.1 Use checker-derived setter parameter types for property writes, keep read types for hover, align eager/lazy member-type availability, and classify canonical Lit directives and sentinel values as explicitly unsupported; add asymmetric-accessor, erroneous-member, directive, `noChange`, `nothing`, and union regression tests.
- [x] 6.2 Enforce cancellation and snapshot/generation validity across cached and enriched feature operations, make expression handles snapshot-bound while preserving member successor transitions, and admit checker-known local project imports without admitting dependencies; add deterministic race, stale-handle, cancellation, and project-boundary tests.
- [x] 6.3 Propagate static-markup uncertainty to dependent document bindings, correct escaped-surrogate and enclosing-name mappings, match Lit's unquoted `/>` separator, and retain the nearest child owner; add static comment/raw-text, Unicode, escaped-name, self-closing, and nested-owner tests.
- [x] 6.4 Scope completion to a property-name suffix in the current open start tag and a concrete element, support unfinished tags, and enrich lazy components needed by mixed-binding hover/definition; add repeated-tag, cross-template, ordinary-attribute, unfinished-tag, and lazy-feature tests.
- [x] 6.5 Bound fallback parsing to the current start tag, use ordered mapping/owner lookup, cache tag-resolution promises, and seed exact-range expression nodes during extraction; rerun the review benchmarks and add request-count/performance regression evidence without establishing representative-project budgets.
- [x] 6.6 Update `verification.md` and affected package/parity documentation for the remediated behavior, validate OpenSpec strictly, rerun all review reproductions, and run the standard build, typecheck, lint, format, and full test set.

## 7. Follow-up review remediation

- [x] 7.1 Make generic accessor write targets explicitly unavailable without approximate substitution, reject getter-only/readonly write targets, classify Lit values through type-parameter constraints with cycle protection, and check error types before explicit `any`; add two-heir, readonly, generic-sentinel, and erroneous-`handleEvent` regressions.
- [x] 7.2 Intern expression handles separately within each snapshot and validate project-source membership through the current TypeScript program before lazy scope expansion; add stable-store, sibling-import, excluded-file, nonexistent-file, and dependency tests.
- [x] 7.3 Replace prefix regular expressions with a single-pass HTML lexical scanner shared by marker preparation and fallback recovery, covering comments, quotes, text `<`, unfinished tags, and quoted `>`; rerun the prefix benchmarks without introducing timing gates.
- [x] 7.4 Use lexical state for completion and self-closing separators, pop non-containing owners after closed/void elements, and suppress hover/definition in unknown static regions; add quoted-value, comment, unfinished-tag, sibling/void-owner, and static-feature tests.
- [x] 7.5 Update the delta verification, design, package/parity guidance, and dated performance evidence; run strict OpenSpec validation, all new reproductions, and the standard full validation set.

## 8. Third review remediation

- [x] 8.1 Keep type-constraint cycle detection local to each recursion path and compute each collected member's readonly flag once; add shared-union/intersection-constraint, genuine-cycle, directive-branch, and request-count regressions.
- [x] 8.2 Make synchronous membership, asynchronous validation, and direct extraction use the full current project, validate new lazy files before scope publication, and reuse the initial lazy snapshot; add before/after-scope, import-removal, rejected-scope, and first-request RPC regressions.
- [x] 8.3 Handle complete comment/doctype delimiters and RCDATA/RAWTEXT in the HTML scanner; suppress completion for static-uncertain documents, use parse5 casing, and retain attributes from incomplete start tags; add comment-arrow, doctype, textarea/style, static, uppercase, and duplicate-attribute tests.
- [x] 8.4 Update OpenSpec evidence, design, package/parity guidance, and performance notes for the third review; rerun every third-review reproduction and the standard full validation set.

## 9. Fourth review remediation

- [x] 9.1 Match RCDATA/RAWTEXT closing tags incrementally without consuming the expected slash or lowercasing a growing candidate, preserving state across template segments and rejecting false suffixes immediately; add all-tag, casing, whitespace, false-close, inside/outside, and scanner-performance regressions.
- [x] 9.2 Use the current program's complete source-file set for synchronous admission, distinguish uninitialized lazy membership from exclusion, cover triple-slash references, and reuse one initial program across cold validation and extraction without publishing rejected scope.
- [x] 9.3 Update OpenSpec evidence, design, package/parity guidance, and performance notes for the fourth review; rerun all fourth-review reproductions and the standard full validation set.

## 10. Fifth review remediation

- [x] 10.1 Version cold lazy initial programs and their source-file sets with overlays, reject stale asynchronous publication, and dispose unused snapshots once after their users finish; add update/removal, import-edit, concurrent-validation, and disposal regressions.
- [x] 10.2 Reconsider interrupting `<` characters during RCDATA/RAWTEXT closing-tag matching, accept only HTML closing-tag delimiters, and treat an initial value slash as unquoted content; add interrupted-candidate, delimiter, and inside/outside-text regressions.
- [x] 10.3 Update OpenSpec evidence, design, package/parity guidance, and performance notes for the fifth review; rerun all fifth-review reproductions and the standard full validation set.

## 11. Sixth review remediation

- [x] 11.1 Serialize initial lazy scope construction, preserve validation-reader ownership with an independent graph snapshot when necessary, and make final version checks and state publication atomic; add concurrent-extraction, reader, publication, follow-up update, and disposal regressions.
- [x] 11.2 Serialize overlay mutations separately, prepare cold overlay changes without early publication, recheck cancellation before committing, and publish validated source files only after the signal check; add update/removal and cancelled-validation regressions.
- [x] 11.3 Update OpenSpec evidence, design, package/parity guidance, and performance-check instructions for the sixth review; rerun every sixth-review reproduction and the standard full validation set.

## 12. Seventh review remediation

- [x] 12.1 Reproduce overlapping lazy reads, import changes, queued removal and delayed cancellation with regression tests. Cover the public registry and discovery APIs.
- [x] 12.2 Coordinate first scope and validation with overlay publication, order removal with writes, and preserve committed membership and text on cancellation. Check snapshot ownership and recovery.
- [x] 12.3 Reconcile the active scope after removing its only import and keep public mutation results consistent with engine commits when cancellation arrives during cleanup.
- [x] 12.4 Serialize active scope expansion with overlay publication and verify that an invalidated cold builder releases its snapshot once.
- [x] 12.5 Update the delta spec, design and verification evidence. Rerun prior reproductions, full validation and all six local performance scenarios.

## 13. Compatibility with accepted discovery and registry contracts

- [ ] 13.1 Add a regression test with a standalone package entrypoint under `node_modules`. Reproduce the lazy rejection, compare eager and lazy public components, and verify that an unrelated installed package stays excluded.
- [ ] 13.2 Separate discovery root admission from template admission. Preserve explicit package roots across scope extension and overlay reconciliation. Test that cold and initialized template requests still reject dependencies without publishing a rejected scope or losing public metadata.
- [ ] 13.3 Test cancellation deterministically before commit and between discovery commit and registry publication for scope changes, overlay updates, and removals. Check the abort reason, returned view, current view, subsequent collection, generation, and overlay provenance. Cover read-only cancellation separately.
- [ ] 13.4 Verify ordering and reachability with multiple roots and virtual overlay restoration. Compare the final diff with all three capability deltas and their accepted dependencies. Run the relevant before/after performance scenarios, full project checks, and strict OpenSpec validation. Update verification evidence and resolve any remaining discrepancies before acceptance.

## Workflow follow-up

- Review the proposal, design, delta spec, and implementation evidence with issue #23 before acceptance.
- Sync and archive the change only after implementation and validation are accepted.
