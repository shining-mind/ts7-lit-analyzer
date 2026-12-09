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

## Workflow follow-up

- Review the proposal, design, delta spec, and implementation evidence with issue #23 before acceptance.
- Sync and archive the change only after implementation and validation are accepted.
