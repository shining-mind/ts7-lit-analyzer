# Tasks

## 1. Baseline and shared policy

- [x] 1.1 Run `pnpm install --frozen-lockfile`, `pnpm perf:setup` and the local `pnpm perf` scenarios before runtime edits. Capture the host scenarios `pnpm perf cli cli-scope memory editor` separately with the pinned VSIX. Retain the terminal results for comparison without a baseline file.
- [x] 1.2 Inventory all 23 matrix IDs against the pinned legacy fixture, including three skipped boolean cases and missing upstream tests. Run `pnpm test:baseline` and record owners, priorities and current evidence in `docs/parity.md` without changing legacy expectations.
- [x] 1.3 Add typed core options and immutable per-session policy. Verify all 23 built-in levels against the legacy default and strict profiles. Test overrides after profile selection, enabling initially disabled rules, invalid options, caller mutation, concurrent isolation and the inactive CSS reservation. Document the core API separately from host settings.
- [x] 1.4 Introduce the per-file rule context and ordered diagnostic collection without expanding discovery or registry APIs. Route the existing checks through it. Test shared rule ownership, independent incomplete issues, duplicate prevention, stable UTF-16 ordering and disabled-rule behavior in eager and lazy modes.
- [x] 1.5 Separate built-in definitions from common dispatch. Use a test-only definition outside the legacy IDs to verify profile levels, overrides, validation of unregistered and duplicate IDs, diagnostic ordering and deduplication, snapshot retention, cancellation and supersession. Document the trusted-rule boundary without adding public registration, loading or sandboxing.

## 2. Host delivery and structural diagnostics

- [x] 2.1 Widen the diagnostic contract to include warnings and adapt both hosts. Test code, list and Markdown warning totals, exit 0 for warnings, 1 for errors and 2 for execution failure. Verify VS Code severity mapping and update the CLI and editor READMEs.
- [x] 2.2 Retain the reliable markup evidence needed for structural checks and suppression. Test static values, multiple interpolations, absent expressions, optional end tags, malformed input, comments, escaped names, CRLF and non-BMP ranges without breaking edit projection.
- [x] 2.3 Implement `no-expressionless-property-binding`, `no-unintended-mixed-binding`, `no-unclosed-tag` and `no-legacy-attribute`. Test each with enabled, disabled and valid controls, including self-closing markers, CSS regions and recovery. Update the four parity rows.
- [x] 2.4 Apply HTML ignore comments to the next reliable element subtree. Verify identical suppression for built-ins and the test definition. Test sibling boundaries, nested templates, interpolated comments, unsuppressed coverage issues and unaffected property features. Document the syntax and its limits.
- [x] 2.5 Verify default warnings, mixed severities, suppression and unsaved repairs in the real Extension Development Host and the root CLI/Problems parity suite. Run `pnpm --filter ts7-lit-extension test:providers` and `pnpm test:parity` with the pinned VSIX and assert exact ranges and stale-result rejection.

## 3. Native and component targets

- [x] 3.1 Prove global tag-map resolution and inherited, augmented, readonly and asymmetric member behavior through the pinned checker on spawned and server-owned projects. Test a shadowed name, a project without DOM and a component override. Record the verified limits in the core README.
- [x] 3.2 Implement core target selection and effective attribute lookup. Test `input.value`, `?disabled`, inherited `.popover`, a literal union and a generic member against same-program assignments, including an unsaved type change. Keep JavaScript-only and declaration-backed components covered.
- [x] 3.3 Separate boolean source and target diagnostics and remove the fallback that reintroduces disabled or superseded attribute names. Verify native `?type`, boolean aliases, constrained sources, target unions, missing options, nullable operands and the three legacy skip equivalents. Document the diagnostic ID migration and source policy.
- [x] 3.4 Add the bounded HTML name and reflection mapping and implement the five unknown-name rules for tags, properties, attributes, events and slots. Test enabled and disabled levels, global names, ARIA and data attributes, named and default slots, missing documentation and conflicting registrations. Update each parity row with evidence.

## 4. Part outcomes and conversion

- [x] 4.1 Replace blanket Lit rejection with canonical per-branch outcomes. Test `nothing`, `noChange`, shadowing, aliases, re-exports, constraints, cycles and branch order across all applicable parts. Verify property writes against TS7 undefined in both nullability modes and document the runtime distinctions.
- [x] 4.2 Implement ordinary static, expression and mixed attribute analysis. Cover String, Number, Boolean, Array and Object options, explicit aliases, default and disabled mappings, finite literal unions, presence, removal and mixed interpolation order. Compare typed writes against direct assignments and test unavailable conversions.
- [x] 4.3 Test named, inline, computed, inherited and outbound-only converters, paired implementations and unsaved option changes. Verify unknown behavior stays incomplete and a throwing user converter never runs. Record the supported conversion table and gaps in core documentation.
- [x] 4.4 Implement and test `no-boolean-in-attribute-binding`, `no-complex-attribute-binding` and `no-nullable-attribute-binding` alongside the general type rule. Check precedence, overrides, ARIA, empty text, numeric strings and valid controls, including the corrected nullish message. Update the corresponding parity rows.
- [x] 4.5 Cover listener unions, removal, callable and erroneous `handleEvent`, unknown values and documented events. Verify no payload inference claim or loss of callability checks when an event name is undocumented. Document the exact rule scope.

## 5. Directives and rendering

- [x] 5.1 Add child and element position checks. Verify primitives, nodes, iterables, nested templates, a number in element position producing only `no-incompatible-type-binding` at the expression, independent CSS bodies and unresolved static markup. Replace obsolete unsupported-child fixture expectations with real incomplete cases where needed.
- [x] 5.2 Implement canonical placement and value handling for the built-in families listed in the design. Exercise positive and negative real Lit fixtures including `ifDefined`, `live`, `classMap`, `styleMap`, `repeat`, `ref` and child-only directives. Test impostors and record intentional differences in the directive parity row.
- [x] 5.3 Test a user directive with a proven concrete output, an overriding update, a recursive or opaque result and a union with a known failure. Assert the analyzer never executes code from the analyzed project and preserves uncertainty. Document verified output and placement coverage.
- [x] 5.4 Exercise both rules enabled, either disabled and both disabled on a plain number, misplaced `repeat`, invalid directive arity and a correctly placed `live` with a bad payload. Verify only actual placement or arity violations use `no-invalid-directive-binding` and no disabled finding reappears under another ID.

## 6. Declaration and import rules

- [x] 6.1 Check invalid custom-element and attribute names on the requested source's own declarations, including rejected registrations and files without templates. Test valid, dynamic, dependency and unselected controls and link independent fixtures for both missing upstream tests.
- [x] 6.2 Check Lit conversion configuration, property visibility and missing global element type definitions. Test matching and mismatched constructors, literal types, decorators, static options, state, private members, disabled attributes and cross-file tag maps. Document severity and eligibility for each rule.
- [x] 6.3 Implement optional missing-import checks using the current program. Cover local, side-effect, transitive, barrel, cyclic, type-only, sibling bootstrap, dynamic, ambiguous and unresolved paths. Verify no traversal when disabled, unchanged availability and recovery after an intermediary overlay. Document the static-path limit in the parity matrix.

## 7. Cross-cutting verification

- [x] 7.1 Exercise eager/lazy equivalence, project references, enrichment during analysis, same-snapshot supersession, cancellation, retained views, zero retention and shutdown during pending lookups. Confirm no dependency template reads, duplicate programs or stale diagnostic publication.
- [x] 7.2 Audit all 23 built-in legacy IDs and every intentional correction against the updated fixture links, profile levels and coverage claims. Confirm all 22 non-CSS rules have TS7 positive and negative cases, while the independent legacy skips and #9 ownership remain visible.
- [x] 7.3 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with the pinned VSIX, `git diff --check` and `pnpm exec openspec validate --all --strict`. Compare the resulting diff with the accepted and proposed scenarios.
- [x] 7.4 Repeat the same performance scenarios serially with the same fixtures, compare latency, memory, RPCs and transferred files under the local thresholds, and investigate sustained regressions. Report before and after results and any remaining coverage gaps.
