# Tasks

## 1. Baseline and regression controls

- [x] 1.1 Record the starting SHA and run the existing unknown-name, accessor, markup-feature, declaration-metadata and manifest-race suites before runtime edits; confirm the current `datetime`, `srcset` and `datetim` outputs as controls for #112.
- [x] 1.2 Capture the clean product inputs with `pnpm perf:compare --capture --json`, record the snapshot reference, and run the selected `template`, `edit` and `metadata` baseline workloads serially with their correctness assertions enabled.
- [x] 1.3 Add focused failing regression fixtures for an inherited alias, asymmetric accessors, a generic member, documented/absent/incomplete events and a `data-*` presence binding; run them on the baseline to distinguish existing behavior from the BD-7 changes.

## 2. Shared HTML vocabulary and namespace lookup

- [x] 2.1 Add semantic HTML vocabulary unit cases for tag/global scope, HTML casing, `on*` events, reflected property names, conversion, keywords, custom-data merging, `data-*`, ARIA and HTML/SVG isolation; run the owning core unit selection.
- [x] 2.2 Implement the immutable built-in index and compose it with session-local data in `Targets`, preserving the existing native recognition gate for #112; verify the vocabulary and existing `no-unknown-attribute` suites in eager and lazy modes.
- [x] 2.3 Pass `htmlData` into ordinary and prepared markup query inputs and migrate completion, hover and value choices to the shared vocabulary without changing native acceptance; verify diagnostics, coverage, completion, hover and original ranges for native controls, wrong-element attributes, custom HTML data and SVG, including two sessions with different vocabularies on one registry.
- [x] 2.4 Document the shared lookup and its #112 acceptance handoff in the BD-7 design history, and verify the documentation accurately names the remaining native behavior gap.

## 3. Shared aliases and member write evidence

- [x] 3.1 Extend `AttributeTarget` with effective component attribute/member identity and migrate target resolution, completion, hover and definition to that result; run alias, literal-choice, toggle and navigation regressions in both discovery modes.
- [x] 3.2 Verify an inherited aliased asymmetric accessor uses its setter for writes, getter for hover and the same declaration for definition with `no-unknown-attribute` enabled, disabled and suppressed; cover unavailable writes without getter substitution and retain the existing generic-receiver boundary.
- [x] 3.3 Add overlay edits that rename an alias and change its backing declaration, compare incremental answers with fresh sessions after position shifts and overlay removal, and assert exact current UTF-16 ranges with no stale target reuse.
- [x] 3.4 Exercise a representative inherited-alias accessor through the built CLI and real editor providers, update the owning fixture guide if its example changes, and run the focused CLI/VS Code parity and Extension Development Host selections.

## 4. Explicit event evidence and policy-independent features

- [x] 4.1 Replace `isUnknownEvent` with cached `known | missing | unavailable` evidence and update `no-unknown-event`; on one incompletely documented component verify known native `click` and confirmed custom events alongside an unmatched name, plus proven-absence ranges and `binding-type-unavailable` only for the unmatched active check.
- [x] 4.2 Verify the unavailable-event matrix with a valid listener: `off` has no name diagnostic or name-check issue, `warn`/`error` have only the issue, HTML suppression retains it, and listener callability remains independent in every configuration.
- [x] 4.3 Migrate event completion, hover and definition to the shared evidence while preserving demand-driven type display, nearest documentation/dispatch navigation and component-origin presentation; run the event rule and markup feature suites eagerly and lazily.
- [x] 4.4 Remove `rejectsDocumentedEvent` and the active-rule branch from markup documentation queries; update `declaration-metadata.test.ts` for both rule levels and assert that the same CEM-only event retains completion/hover while enabled canonical evidence reports its unknown-event diagnostic, including prepared queries and manifest freshness races.
- [x] 4.5 Add current-after-edit coverage for changed event evidence and verify the same scenarios through core, CLI/VS Code parity and a real Extension Development Host; update the affected fixture or parity documentation with the established behavior.

## 5. Integrated verification

- [x] 5.1 Run Prettier on changed files, then `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate --all --strict`; resolve all failures caused by this change.
- [x] 5.2 Run the full analyzer-core suite, workspace integration and E2E selections covering binding rules and CLI/VS Code parity, the real extension suite and the installed VSIX; record any environment-blocked check explicitly rather than substituting mocks.
- [x] 5.3 Preview `pnpm perf:compare --base <captured-ref> --affected --list`, then run serial paired comparisons for the selected core workloads and the affected `cli-reference`, `cli-catalog`, `editor-catalog` and `editor-typing` scenarios; report medians, applicable p95/MAD, signed deltas, memory and work counters.
- [x] 5.4 Compare the final diff with every delta scenario, retire or update BD-7 in `docs/known-deviations.md` only after the replacement is verified, and confirm no generated timings, temporary reports or test artifacts are included in the deliverable.

## 6. Review rework

- [x] 6.1 Reproduce all review findings on the current tree, compare the affected native and event controls with the base, and capture the pre-rework product state and applicable performance measurements.
- [x] 6.2 Restore legacy native conversion and reflected-property evidence independently of generated descriptions; cover `inert`, `autofocus` and `playsinline` in both profiles without changing the #112 controls.
- [x] 6.3 Resolve native event-name existence independently of payload validity; cover an erroneous payload, an absent neighbor, an unavailable map and hover presentation.
- [x] 6.4 Preserve native enumerated value choices independently of diagnostic recognition, with the four reported scopes, a wrong-element control and authoritative component conversion.
- [x] 6.5 Filter session HTML attribute completion by effective positive targets so displaced and disabled component names stay hidden while independent ordinary and Boolean names remain eligible with both rule levels.
- [x] 6.6 Merge session event-name evidence with more specific component and platform presentation, preserving one choice per spelling, native type and prose, component origin and custom-only fallback.
- [x] 6.7 Remove native name-completion checker work through a shared identity lookup and bound the built-in attribute-list cache to known tag scopes; add request-count and cache-reuse regressions.
- [x] 6.8 Close the 4.5 cross-host gap by editing a component event declaration with an unchanged consumer under an explicit name rule, comparing saved CLI and real-editor results, unsaved and restored states, and separate incomplete-event coverage.
- [x] 6.9 Run focused and full validation, repeat affected paired performance measurements with work counters, compare the final diff with every review finding and record only verified resolutions.

## 7. Demand-driven presentation follow-up

- [x] 7.1 Capture the current product state, reproduce event-name request counts and native tag documentation loss, and measure the short affected template baseline.
- [x] 7.2 Keep event-name checks free of payload and documentation work, avoid DOM lookup for an explicit custom positive, load native presentation only for hover, and use shared attribute identity for definition.
- [x] 7.3 Preserve built-in tag documentation when session HTML data repeats a native tag while retaining component priority, custom-only tags and one choice; verify both discovery modes and run focused checks plus the paired template comparison.

## Workflow follow-up

- Remove the #129 dependency blocking #112 once the shared HTML lookup is validated, and update the issue 129 acceptance evidence.
- Sync the verified deltas and archive the change through the OpenSpec archive workflow after review requirements are satisfied.
