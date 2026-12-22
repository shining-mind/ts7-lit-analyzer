# Proposal

## Why

[Issue #5](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/5) needs diagnostics beyond the two fixed expression checks. [#3](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/3) supplies mapped template documents and [#4](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/4) supplies effective Lit option evidence, so the core can now distinguish property writes, attribute conversion and missing information.

## What Changes

- Preserve the legacy default and strict profiles. Apply session-local `off`, `warn` and `error` overrides after profile selection, including for rules disabled by the profile. Specify ownership and verification for all 23 legacy IDs. Implement the 22 non-CSS rules here and reserve `no-invalid-css` for [#9](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/9).
- Use one rule pipeline for policy, diagnostics, HTML suppression and snapshot lifetime. Keep it open to future trusted rules. Public registration, loading and sandboxing are outside #5.
- Report ordinary invalid element values through `no-incompatible-type-binding`. Reserve `no-invalid-directive-binding` for proven placement or arity violations of actual directives.
- Check native and inherited DOM members, aliases, ordinary attributes, listeners, child and element parts, sentinel values and directives using the current TS7 project. Report unresolved evidence separately.
- Check markup, documented component APIs, Lit declarations and registration imports. Preserve project-wide component availability independently of the import rule.
- **BREAKING** Broaden diagnostic severity from errors only to errors and warnings. New default checks can change CLI exit status and editor findings. Give non-boolean targets their own rule ID while retaining the existing source policy.

## Capabilities

### New Capabilities

- `lit-binding-rules` — shared rule configuration, diagnostic ownership, structural and declaration checks, import reachability and semantic decisions for Lit parts.

### Modified Capabilities

- `lit-template-analysis` — replace fixed checks and blanket unsupported-value outcomes with part-aware evidence and configurable diagnostics.
- `cli-diagnostics` — count warnings separately and preserve error-based exit status.
- `vscode-lit-analysis` — publish and expire both severities in Problems.
- `parity-reporting` — distinguish legacy evidence from TS7 rule ownership, verification and intentional corrections.

## Impact

The analysis session, diagnostic DTO, CLI renderer and editor provider change. Existing discovery and registry contracts supply evidence. They retain their current ownership and expose no new binding strategies. No second compiler, manifest, production dependency or project-selection mode is required.

Host configuration loading, new CLI flags and editor settings belong to #7 and #8. CSS validation belongs to #9, code actions to #10 and project indexing optimization to #54. Event payload inference remains unclaimed.
