# Proposal

## Why

[Issue #7](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/7) needs a standalone CLI that teams can adopt in local checks and CI. The existing command selects a project, runs one batch and renders three formats, but callers cannot configure the core, enforce warning or coverage limits, or migrate existing analyzer settings.

## What Changes

- Read analyzer settings from the selected TypeScript project's effective `compilerOptions.plugins` entry named `ts7-lit-analyzer`. No additional settings file or plugin installation is required. **BREAKING** Projects with only a legacy `ts-lit-plugin` entry receive a migration notice and continue with CLI options and defaults until they rename the entry.
- Expose core rule profiles, per-rule levels, suppression and template tags. Resolve configured global names and custom HTML data in shared diagnostics. Report unsupported settings explicitly.
- Add quiet output, warning limits, opt-in failure on incomplete coverage, file-boundary fail-fast, debug logging and report files. Keep the existing default selection, batch, ranges and status codes for unconfigured checks.
- Verify the packed command offline and document the migration from `lit-analyzer` with tested examples and intentional differences.

## Capabilities

### New Capabilities

### Modified Capabilities

- `cli-diagnostics` — configuration selection, compatibility, execution controls, reports and status policy.
- `lit-binding-rules` — session-local custom HTML vocabulary in core diagnostics with preserved TypeScript evidence.
- `package-testing` — standalone configuration and CI behavior through the installed binary.
- `parity-reporting` — evidence for command and configuration migration, including unsupported settings.

## Impact

The CLI owns parsing, file access and operational policy. The core accepts normalized HTML data alongside its existing session options. The change leaves discovery, editor settings, CSS diagnostics (#9), plugin execution, dependency metadata recovery (#87) and multi-project orchestration outside its scope. No VS Code installation or legacy runtime is required by the command.
