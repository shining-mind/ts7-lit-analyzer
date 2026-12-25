# Proposal

## Why

[Issue #130](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/130) tracks BD-8 in [#91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91). The shared project validator accepts command-line strings through a host switch. Only the CLI has command-line input.

## What Changes

- Normalize five exact scalar spellings in the CLI before shared validation. Preserve every existing flag, project level, alias and precedence rule.
- **BREAKING** for programmatic users of the optional third argument of `ruleLevel` in `@ts7-lit-analyzer/analyzer-core/project-settings`. Expose the two-argument validator. Callers with textual arguments convert them in their own parser. Existing two-argument callers and ordinary CLI invocations keep their behavior.
- Exercise the previous packaged API before migration, then verify the migrated consumer and rejection of command-line strings by shared settings. Publish the audit for [#10](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/10) in the repository.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-diagnostics` specifies exact command-line conversions and rejection of invalid project settings even with valid overrides.
- `lit-binding-rules` defines the exported host-neutral level validator and project vocabulary.
- `package-testing` covers the packaged settings entry point and migration at both runtime and type level.

## Impact

The CLI option parser and the core settings subpath change together before alpha. No new dependency or public entry point is needed. The editor keeps its existing default fallback, redacted warning and live repair contract. Sessions, policy decisions, template analysis, editor scheduling and discovery stay unchanged. Legacy alias removal belongs to #10.
