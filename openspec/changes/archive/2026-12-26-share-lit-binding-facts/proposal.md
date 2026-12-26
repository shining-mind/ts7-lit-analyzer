# Proposal

## Why

Rules, completion, hover and definition still resolve overlapping Lit binding facts independently, so native HTML vocabulary, effective aliases and event evidence can disagree across features or with rule configuration. Issue [#129](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/129) is the BD-7 alpha boundary work required by [#91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91): core should resolve these facts once on demand while each caller retains its own eligibility and presentation decisions.

## What Changes

- Introduce a shared, namespace-aware HTML vocabulary consumed by target resolution and markup features. Represent native attributes, reflected DOM properties, documentation, value constraints and conversion evidence separately, and merge session-local HTML data without inventing component or type evidence. Leave the native attribute acceptance fix and its `datetime`/`srcset` regression ownership in [#112](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/112).
- Resolve effective component attribute aliases through one shared path for diagnostics, completion, hover and definition, including inherited aliases and exact casing. Preserve independent feature eligibility when conversion, write evidence or a rule is unavailable or disabled.
- Carry the available member write type through shared binding resolution. Keep getter-based hover presentation unchanged for [#100](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/100), never substitute a getter for a write target, and leave generic instantiation to [#107](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/107).
- Replace the Boolean unknown-event answer with shared known, proven-absent and unavailable evidence. Only proven absence produces `no-unknown-event`; while that name check is active, unavailable evidence retains explicit coverage reporting.
- Decouple documented event completion and hover from `no-unknown-event` enablement. Allow eligible CEM documentation and an unknown-event diagnostic for the same name when canonical evidence proves absence. Repeat the same queries with the rule enabled and disabled and preserve eager/lazy parity, original UTF-16 ranges, directive handling, part eligibility and current results after edits.
- Add focused rule, core integration, CLI/VS Code parity and real-editor regression coverage, then compare the affected core, CLI and editor performance scenarios against the recorded baseline.

## Capabilities

### New Capabilities

None. The shared resolver is an internal boundary within the existing Lit template analysis capability.

### Modified Capabilities

- `component-registry`: Keep applicable CEM event documentation eligible independently of the unknown-event rule level and canonical diagnostic evidence.
- `lit-binding-rules`: Require shared namespace-aware target and alias evidence, explicit event evidence states, and unknown-event diagnostics based only on proven absence.
- `lit-template-analysis`: Require the same resolved binding facts across markup features, independently of rule policy, while preserving read/write type distinctions, source ranges and snapshot validity.

## Impact

Affected implementation is centered on `packages/analyzer-core/src/template/semantics/`, `markup-features.ts`, `markup-definition.ts`, markup query orchestration in `analysis.ts`, and the unknown-name rules. Existing public template result DTOs and discovery APIs remain compatible; live checker objects stay inside snapshot-scoped internal semantics.

Tests span analyzer-core rule and integration suites, workspace CLI/VS Code parity and real VS Code feature scenarios. No new dependency is planned. Native HTML acceptance behavior and typo ownership remain with #112, generic substitution with #107, hover presentation changes with #100, and presence-binding policy with #108.
