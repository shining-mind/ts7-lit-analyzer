# Proposal

## Why

[Issue #24](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/24) needs a command that checks Lit bindings in a real project. The current executable prints its version even when given a source file, while the core already reports precise binding diagnostics.

## What Changes

- **BREAKING** Make `ts7-lit-analyzer` equivalent to `ts7-lit-analyzer .`. Move the version check to `--version` and provide `--help`.
- Accept files, directories and globs in one configured project. Search from the working directory by default and let `--project` select a configuration explicitly.
- Run the existing async TS7 analysis through the core. Render its diagnostics in `code`, `list` and `markdown` with exact, consistently numbered ranges. Use dash-case for long options, including `--no-color` to disable ANSI styling.
- Report skipped checks separately. Distinguish binding errors from invocation or execution failures, including an empty selection.
- Exercise the built and packed executable against valid and invalid sources. Document verified compatibility with the pinned `lit-analyzer` and deliberate differences.

## Capabilities

### New Capabilities

- `cli-diagnostics` covers invocation, project and input selection, core analysis, human-readable reports and exit status.

### Modified Capabilities

- `package-testing` moves the existing bin smoke assertion to `--version` and adds real analysis checks in a standalone installation.

## Impact

The CLI adds `commander` as a production dependency and `@commander-js/extra-typings` as a development dependency. Update the workspace lockfile and offline packaging fixture accordingly. The command keeps its existing name and empty runtime module surface. The CLI consumes the public analyzer core and adds no second TypeScript client, checker or manifest requirement. The existing template, registry and parity-reporting contracts remain in force.
