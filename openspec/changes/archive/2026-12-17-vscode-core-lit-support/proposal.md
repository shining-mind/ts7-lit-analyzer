# Proposal

## Why

[Issue #8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8) extends the working property providers to the main Lit editing workflow. Today markup has no bundled syntax highlighting, navigation selects whole declarations, and alternating between open consumers can repeat checks.

## What Changes

- Ship licensed HTML and CSS TextMate injections first. Keep interpolation expressions under the host language and verify highlighting before analysis is ready.
- Expose context-sensitive tag, property, attribute, boolean, event, literal and slot completion. Share target resolution with hover and definition. Preserve known components without a local import and the existing diagnostic policy.
- Show binding syntax, checker types, bounded alias details and safe documentation, including built-in HTML data. Navigate to exact class and member identifiers while preserving full declaration ranges.
- Navigate from HTML bindings, tag names and slot values to source-backed JSDoc when the corresponding code declaration is absent. Support event dispatch locations and multiple targets. CSS navigation remains in #9.
- Use [#49](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/49) batches for scheduled and interactive refreshes. Retain bounded current results for alternating queries and preserve [#71](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/71) freshness across projects.
- Keep verified Problems visible in VS Code when one diagnostic cannot be displayed. Resolve captured documents by URI, recover from model drift and reserve coverage transitions for complete publications. Keep CLI validation strict.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vscode-lit-analysis` covers highlighting, TypeScript coexistence, provider behavior and exact user-visible results.
- `lit-template-analysis` defines host-neutral completion, hover and navigation results and bounded per-file semantic reuse.
- `ts7-component-discovery` supplies declaration and identifier spans for named classes and members.
- `component-registry` preserves these spans through aliases, inheritance, enrichment and refresh.
- `editor-host-orchestration` batches current consumers and guards interactive results through publication.
- `package-testing` verifies grammar assets, attribution, installed behavior, cross-host parity and reproducible editor work counts.

## Impact

The change spans discovery, core, the desktop extension and root integration fixtures. It requires a reviewed offline source of HTML documentation and attributed grammar assets. Keep the existing single-file and property APIs, server ownership, SDK minimum and CLI behavior. Deliver in sequential PRs under #8. CSS language intelligence (#9), SVG highlighting and editing commands (#10), declaration maps (#62), coverage recovery (#72) and request queue isolation (#73) stay separate.
