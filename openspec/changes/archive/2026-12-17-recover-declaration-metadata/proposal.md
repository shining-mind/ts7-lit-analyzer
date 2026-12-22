# Proposal

## Why

[The consumer experiment](../../../docs/research/2026-12-17-declaration-metadata-recovery.md#consumer-experiment-in-the-extension-development-host) resolves an inherited property in all four cases, yet three lose its HTML alias and a change to that alias can leave declaration bytes unchanged. [#81](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/81) defines how both hosts can recover those facts while keeping the consumer's TypeScript project authoritative.

## What Changes

- Recover missing facts lazily for components reached through `.d.ts`. Preserve the declaration's shape, inheritance, checker types, descriptions and canonical ranges. A verified effective Lit configuration supersedes a displaced documented alias on the same field. Preserve independent documented attributes.
- Use explicit evidence first, then an optional Custom Elements Manifest (CEM) and targeted static analysis of verified installed JavaScript. Track the owner, origin, freshness and completeness of each fact. Never infer an HTML attribute solely from a public property.
- Accept a uniquely linked CEM binding in a declaration-only install. Withhold a CEM-only binding when its installed implementation resolves but cannot establish the mapping. Report the affected gap and retry when evidence changes.
- Keep a confirmed name usable when conversion is unknown. Lowercase only proven implicit or enabled Lit names and retain explicit aliases exactly. Share the same decisions for HTML bindings in VS Code and CLI diagnostics. Keep unverified checks visible as incomplete.
- Refresh affected records on artifact changes, including alias-only rebuilds, removal and creation. Keep stable queries cheap. Use a temporary, bounded JS Program on the existing TS7 connection. Keep dependency projects out of the workspace and never execute dependency code. Run checker-backed strategies in isolation and transfer only serializable facts.
- Deliver the manifest adapter in [#6](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/6) and integrate supplementary JS and consumers in [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62). This change plans that shared behavior. The separate navigation slice of #62 can follow verified declaration maps independently. A mapped source never establishes installed runtime behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` — resolve supplementary evidence within the consumer's dependency boundary.
- `component-registry` — retain provenance and publish coherent, current facts.
- `lit-template-analysis` — gate HTML features independently by available evidence.
- `lit-binding-rules` — distinguish unknown names, unproven conversions and incompatible values.
- `cli-diagnostics` — report shared outcomes without expanding template selection.
- `vscode-lit-analysis` — display confirmed names, types and verified links.
- `editor-host-orchestration` — observe dependency artifacts outside the TS7 program and reject obsolete work.
- `package-testing` — verify a built dependency in both hosts and measure work.

## Impact

Discovery owns extraction. Core owns registry lifecycle, conversion and template semantics. The hosts consume those results. Existing declaration-only and JS-only use remains supported. Optional local reads add I/O and cache invalidation responsibilities. No new required manifest, process, runtime dependency, CLI flag or editor setting is proposed.
