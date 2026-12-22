# Review

## Merge blockers

### 1. An unchanged overlay hides subsequent saved-manifest changes

**Severity:** high — stale evidence remains current after a disk replacement

**Evidence:** `packages/cem-analyzer-ts7/src/recovery/artifacts.ts:197-248` makes startup read the saved file and accepts it only when its bytes equal the overlay. However, `record` stores the overlay-based `info.stamp`, and `current` at `artifacts.ts:319-340` runs `inspect` with the same overlay. Once the saved file changes, the overlay stamp remains unchanged even though startup's saved-bytes precondition is no longer true. `StartupDocumentation.current` reuses that check at `packages/analyzer-core/src/server/startup-documentation.ts:217-219`, so both preliminary and retained documentation can remain stale. This violates the freshness scenarios in `specs/editor-host-orchestration/spec.md:72-87` and the design requirement to deny inputs known to differ from saved evidence.

**Empirical reproduction:** Read a CEM through `readStartupManifest` with an identical overlay, replace the on-disk JSON with same-length different content, and call `current` with the unchanged overlay. The probe returned:

```json
{
  "savedBytesChanged": true,
  "unchangedOverlayStillCurrent": true,
  "withoutOverlayCurrent": false
}
```

**Required fix:** Preserve and revalidate the physical saved-file stamp independently of the overlay stamp for startup reads, or reject startup evidence whenever a manifest overlay is present. Route reuse must also fail when the saved bytes no longer agree with the overlay.

**Regression coverage:** Start with identical saved and overlay text, replace the saved file with same-length content, and verify that the early query and retained documentation stop using the old input. Cover subsequent restoration to matching bytes and an overlay text change.

### 2. Barrel-only imports lose the canonical documentation bridge after discovery

**Severity:** medium — direct and barrel imports have different accepted behavior

**Evidence:** `collectManifestDocumentation` assigns `declarationFile` only when the selected class is declared in the imported module (`packages/cem-analyzer-ts7/src/recovery/manifest-documentation.ts:131-153`). For an explicit CEM `js` export from `dist/index.js` to `dist/cards.js`, the resulting class has no declaration bridge. After discovery, `componentEntry` accepts only `declarationFile === evidence.fileName` or `module === evidence.fileName` (`packages/analyzer-core/src/registry.ts:69-81`). The manifest implementation path `dist/cards.js` does not match the canonical declaration `dist/cards.d.ts`, so the entry becomes discovery-only and CEM-only class prose and independent documentation disappear. This violates the direct/barrel equivalence in `specs/ts7-component-discovery/spec.md:7-11` and the canonical bridge requirements in `design.md:41`.

**Empirical reproduction:** A barrel-only consumer imported `Direct` from `metadata-kit`; the CEM explicitly exported `Direct` from `dist/index.js` to `dist/cards.js`, and TypeScript resolved the same class to `dist/cards.d.ts`. The probe returned:

```json
{
  "declarationBridge": null,
  "acceptedSource": "discovery",
  "retainedTagDescription": null
}
```

**Required fix:** Retain a unique TS7-backed class/declaration association through each explicit manifest export hop. Do not infer the declaration by replacing the extension. A barrel route needs the same canonical association as the corresponding direct route, including renamed exports.

**Regression coverage:** With only a barrel import, verify a CEM-only class description and an independent documented event before and after the first discovery commit. Repeat with a renamed export and two classes that cannot share a declaration association.

### 3. Inherited documented events disappear at the discovery transition

**Severity:** medium — an eligible early name is not retained by the accepted query

**Evidence:** `describe` deliberately collects events through same-package superclasses and records their declaring class (`manifest-documentation.ts:201-269`). The early query can present those events. After discovery, completion accepts an additional documented event only when `declaredBy` equals the component class itself (`packages/analyzer-core/src/template/markup-features.ts:249-257`). The hover fallback has the same same-class restriction at `markup-features.ts:682-696`. Consequently, an unambiguous event inherited from a documented base vanishes when the first discovery view commits. This contradicts `design.md:79`, which requires retaining an independent event when TS7 uniquely identifies both the component and the event-declaring class.

**Required fix:** Bridge the event's `declaredBy` class to its canonical declaration and use that association to admit independent inherited documentation. Keep withholding ambiguous or contradicted events and preserve the active unknown-event policy.

**Regression coverage:** Put `opened` only on a CEM base class, import a documented subclass through direct and barrel routes, and verify one early and one accepted completion/hover for `@opened` with no dispatch type or invented definition. Add an ambiguous-base negative control.

## Follow-ups

- `packages/cem-analyzer-ts7/src/templates/tagged-templates.ts:52-89` retains startup expression nodes in the program-keyed `prepared` map until ordinary extraction consumes the entry or the program becomes collectible. `StartupDocumentation.dispose` does not release that entry. Add an explicit abandonment path for a closed consumer or cancelled ordinary preparation so unused startup extraction does not live for the resident program's lifetime.
- Many tasks for scoped discovery decisions, registry reconciliation, markup mappings and editor lifecycle remain unchecked in `tasks.md`. The findings above are concrete reproduced behavior; they do not establish coverage of the remaining scenarios.

## Parity and review limits

- Legacy has no executable manifest behavior baseline. The intentionally temporary stale-name presentation is documented in the proposal and extension guide; the findings concern stale evidence beyond the permitted lifetime and missing accepted documentation.
- Performance measurements were excluded by request. Observations are based on code paths and deterministic functional probes only.

## Validation

Passed:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`.
- `pnpm exec openspec validate --all --strict` — 11 items passed.
- Focused recovery, semantics, tagged-template and registry tests — 28 passed.
- `node --test tests/declaration-metadata.test.mjs tests/discovery-integration.test.ts` — 191 passed.
- `pnpm test:discovery` — 365 package tests and 8 integration tests passed.
- `pnpm test:registry` — 14 passed.
- `node packages/vscode-extension/fixtures/native-preview/cem-startup.mjs --verify` with the digest-verified Native Preview 1.0.2 archive and VS Code 1.140.0 — passed in a real Extension Development Host.

The two deterministic review probes described in findings 1 and 2 reproduced those findings on the same build. The full `pnpm test` command was not run; the applicable focused suites and real editor handoff were run instead. Performance measurements were not run by request.
