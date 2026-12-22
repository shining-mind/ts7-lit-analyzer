# Tasks

The maintained specifications capture the behavior verified for [PR #96](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/96). Verification included the pinned Native Preview Extension Development Host, direct and renamed-barrel queries, inherited events, and manifest replacement during provider delivery. Unchecked items preserve the broader reconciliation and verification plan. The [pre-archive draft](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/tree/199125eb51bd94b3aa97bd25a8c397ce3fe6bd35/openspec/changes/preload-editor-custom-elements-manifests) records the original delta scenarios.

## 1. Establish the baseline after design approval

- [ ] 1.1 Link the production issue to [#83](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/83), this change and its [large-manifest prerequisite](../2026-12-22-allow-large-custom-elements-manifests/proposal.md). Confirm the starting revision passes the large-CEM replacement test.
- [ ] 1.2 Before editing runtime code, capture the scenarios in [the performance guide](../../../../.agents/docs/performance.md), including core, discovery, metadata, editor startup and typing. Keep local measurements outside Git. Verify the starting build's completion, Problems and navigation. Check that the source and target types in each checker operation belong to the same current TypeScript project and snapshot.
- [x] 1.3 Extend the isolated #83 driver to exercise actual activation, package lookup and provider calls without injecting a known package or patching recovery. Document and run the same driver against the baseline. Verify early, verified and full-index observations are distinguishable, including misses.

## 2. Produce evidence in discovery

- [ ] 2.1 Expose the existing `readManifest`, `hints` and artifact checks through a shared engine entry point. Test schema rejection, access checks, escapes, nested packages, links, missing inputs, overlay conflicts and independent byte and file accounting.
- [ ] 2.2 Reuse the module graph's single-file import and resolution operations and recovery's installed-package route selection. Extend manifest extraction for documented exports, same-package barrels and base classes. Verify the control and Material Web fixtures, cycles, collisions, conditional exports, equal-version copies and a workspace manifest missing from an installed copy.
- [ ] 2.3 Emit links from manifest classes to canonical declarations and scoped evidence from the existing collectors and recovery reconciliation, including `bind`. Document finality criteria and test indexed stubs, incomplete heritage, exhaustive public shape, opaque JS, dynamic overrides, final renames, state, disablement and unknown converters in eager and lazy modes.
- [ ] 2.4 Verify `pnpm test:discovery` and the snapshot boundary tests. Compare fresh and incremental results after a base, re-export, package route or registration changes. Assert unchanged roots and import coverage, no extra index pass or dependency execution, and no repeated resolution or template extraction for the same source and TS7 snapshot.

## 3. Extend the single core registry

- [ ] 3.1 Add immutable component entries, provisional scopes and atomic attachment through the server session. Test both producer orders, same-tag conflicts, independent projects, multiple document routes, canonical declaration lookup and exact discovery record reuse.
- [ ] 3.2 Implement scoped reconciliation and reverse invalidation. Verify in one fixture that a rename and a negative displace only their own claims while unrelated aliases, events, slots, CSS and missing prose survive. Test both lookup orders, conflicting class declarations for the same tag and later removal of an override.
- [ ] 3.3 Test lazy scope contraction, removed or renamed registrations, concurrent manifest arrival, old readers, pre-commit cancellation, post-commit retirement and stale generations. Verify semantic views, coverage, CLI findings and reference eligibility match the ordinary path. Update the registry guide with the provenance and lifetime contract.

## 4. Support documentation queries

- [x] 4.1 Expose the ordinary tagged-template extractor after program validation and before discovery scope collection. Reuse its results for that source and TS7 snapshot during normal preparation. Test Lit aliases, shadowing, nested substitutions, stale text and snapshot replacement. Verify no HTML work during the CEM read and no extra source scanner or parser.
- [ ] 4.2 Reuse core markup tokenization, mappings, assignment filtering and ordering. Test unfinished names, CRLF, astral text, unsafe escapes, quoted delimiters, raw text, modifiers, duplicates and expressions. Assert no preliminary type, toggle, value, edit projection or navigation.
- [ ] 4.3 Integrate validated documentation into prepared and accepted markup queries. Test retained events and prose, dispatch priority, active unknown-event policy and unconfirmed alias exclusion. Verify identical prepared and settled names on one revision and document the narrower startup contract in the core guide.

## 5. Integrate the editor lifecycle

- [ ] 5.1 Pass the first validated program's scoped inputs into the same registry. Test splits, dormant tabs, hoisting, unrelated packages, two workspace roots and existing residents. Confirm native activation and eligible scheduling proceed independently.
- [ ] 5.2 Extend the existing `FeatureStartup` and prepared-name request flow with a phase for the validated TS7 program. Reuse current-run checks. In an Extension Development Host, hold program validation and then hold discovery separately. Verify an ordinary unmarked response only in the second phase, fallback on a miss, cancellation, onSave deferral, single promotion and the transition after the first discovery commit.
- [ ] 5.3 Add early manifest and resolution inputs to the existing `ServerProjectInputs` and `ProjectWatches` handoff. Test same-size replacements, creation, deletion, link retargeting, base edits and a JS-only rebuild. Verify untrusted text, updated spelling, repeated hover and F12, current Problems and independent residents.
- [ ] 5.4 Bound pending reads and parse retention. Test repeated versions, same-object eviction and reactivation, association changes, reconnect, failed publication and shutdown. Assert no stale delivery, leaked watches, duplicate providers or extra warm reads. Document limitations and debug counters in the extension guide.

## 6. Verify the complete change

- [x] 6.1 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with the pinned Native Preview archive and `pnpm exec openspec validate --all --strict`. Verify real provider, installed VSIX and strict CLI parity results against the affected scenarios.
- [ ] 6.2 Repeat the baseline and run `pnpm perf:compare --base <starting-revision>`. Run serial alternating fresh-profile trials for the control, Material direct and barrel, unused dependency, second consumer and edit. Report program readiness, template extraction and correct early answers separately from stale candidates, verified completion, Problems, full collection, warm p95, reads, parses, RPCs, event-loop delay and retained memory. Resolve regressions before enabling preload.

## Review resolution

- [x] Revalidate the saved CEM revision independently of the overlay. Verify that a same-size disk replacement revokes preliminary and retained documentation, that restoration requires a fresh read, and that changing the overlay also invalidates the input. See [finding 1](review.md#1-an-unchanged-overlay-hides-subsequent-saved-manifest-changes).
- [x] Match explicit barrel names to the ordinary discovery record's export and verified class identity. Verify retained prose through a renamed barrel-only export in the Extension Development Host and reject a differently named route. See [finding 2](review.md#2-barrel-only-imports-lose-the-canonical-documentation-bridge-after-discovery).
- [x] Preserve events documented on an identified canonical base. Verify preliminary and accepted hover and completion through direct and barrel imports, reject a same-named unrelated base, and preserve existing definition eligibility. See [finding 3](review.md#3-inherited-documented-events-disappear-at-the-discovery-transition).

### Independent re-review

- [x] Recheck documentation freshness during and immediately before delivering prepared and accepted markup results.
- [x] Establish canonical barrel identity for a matching tag hover on an indexed component without enriching unrelated receivers.
- [x] Preserve event provenance using explicit inherited references and reject unrelated, absent or ambiguous ancestors.
- [x] Apply the same unknown-event eligibility to retained suggestions and diagnostics, including open event inventories.
- [x] Revalidate changed manifest access policies and release abandoned startup template extractions.

A tag completion list can contain a verified tag for an indexed barrel component
before its optional description is available. The list retains its ordinary
discovery scope. A matching hover can establish the class link.
