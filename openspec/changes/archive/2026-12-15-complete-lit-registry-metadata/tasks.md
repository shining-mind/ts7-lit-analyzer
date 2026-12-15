# Tasks

## 1. Discovery evidence

- [x] 1.1 Before runtime edits run `pnpm perf` on the base, keep results in the session and verify all scenario assertions pass.
- [x] 1.2 Add neutral member configuration evidence to engine contracts and strategy fragments. Verify public exports, JSON round trips, exact ranges and absence of native objects or converter source in contract tests.
- [x] 1.3 Implement shared parsing for decorators, compiled decorators, static fields and getters. Test default and enabled names, exact aliases, disabled attributes, state, reflection and quoted keys. Assert that explicit `attribute: 'readonly'` on `readOnly` yields one mapping with explicit evidence.
- [x] 1.4 Capture explicit type and converter options. Test shorthand, references, shadowed constructors, inline functions, object methods and unresolved values. Verify that no user code runs and document the evidence forms.
- [x] 1.5 Test unresolved computed keys and spreads separately inside options and in the outer property map. Assert the affected keys, source ranges, incomplete coverage and recovery of only the facts proven by later writes. Check `...super.properties` before and after a local entry.

## 2. Component and registry integration

- [x] 2.1 Merge effective mappings and evidence through inheritance and declaration pairing. Verify resolved subclass overrides, disabled and state overrides, vanilla and declaration-only controls and an isolated Material Web text-field consumer in discovery tests.
- [x] 2.2 Re-export the contracts from core and document exact attribute lookup in `docs/component-registry.md`. Assert original property casing, exact aliases, eager and enriched parity, lazy unknowns and evidence access without further RPC.
- [x] 2.3 Exercise same-snapshot read and write references for a declared literal union with `type: String` and a JS-only JSDoc union. Test allowed and rejected writes through the checker and consumer template diagnostics.
- [x] 2.4 Cover option-only edits to a base and supplemental JS, including removal, retained snapshots and unaffected members. Verify both modes with `pnpm test:discovery` and registry integration tests.
- [x] 2.5 Test a subclass with unresolved `@property(options)` in eager discovery and lazy enrichment. Check that `base-read-only` and `readonly` are both absent, the issue points to `options`, the property type and unrelated aliases survive, and removing the override restores the inherited alias only in the successor.
- [x] 2.6 Document the two intentional legacy differences in `docs/parity.md`. Link regression fixtures for an external declaration without attribute evidence and referenced property options. Compare the expected mappings and coverage with the pinned legacy analyzer.

## 3. Editor and integration verification

- [x] 3.1 Add a native-preview fixture with a separately registered component. Verify completion range, hover type, unsaved removal and restoration in the real Extension Development Host with `pnpm --filter ts7-lit-extension test:providers`. Document the import-independent behavior.
- [x] 3.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` with the pinned VSIX and `pnpm exec openspec validate --all --strict`. Check the diff against the scenarios for #4.
- [x] 3.3 Repeat `pnpm perf` on the same fixtures, compare latency and counters per the local instructions and investigate sustained regressions before reporting results.
