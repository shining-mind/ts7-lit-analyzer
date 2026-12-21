# Proposal

## Why

The CLI reads the rule profile selected by a project in #7. The VS Code server always constructs the default rule session, so developers can see different diagnostics while editing the same template. This follows the editor work in #8 and #89.

## What Changes

- Select the editor's rule profile from the effective `compilerOptions.plugins` entry named `ts7-lit-analyzer` for the owning TS7 project. Preserve the existing default when the entry is absent.
- Share validation and normalization of `strict`, per-rule overrides and supported rule aliases with the CLI. Keep the existing CLI precedence, validation, reporting, output safety and exit codes.
- Refresh diagnostics after a project configuration change, including inherited settings. Protect open consumers across save modes, cancellation and concurrent projects. Keep unaffected editing and provider queries independent of configuration reads.
- Surface a malformed profile once in Output and continue with the normal defaults. Keep completion, hover and navigation available.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vscode-lit-analysis` defines profile selection, precedence, failure and recovery.
- `editor-host-orchestration` binds configuration evidence to the current project and publication.
- `package-testing` exercises settings in the CLI, server, real editor and installation.

## Impact

The shared analyzer supplies the same immutable rule levels to both hosts. No plugin package or new configuration file is required. The scope covers the rule profile. Template tag extensions, CLI HTML data, logging, command-line flags, disable switches and output destinations retain their existing host behavior.
