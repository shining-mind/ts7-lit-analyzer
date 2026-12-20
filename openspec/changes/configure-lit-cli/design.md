# Design

## Context

The existing command resolves a project from the working directory or `--project`, validates files against one spawned lazy registry, and calls the core once for the ordered selection. The reporting path already preserves both endpoints and keeps coverage separate. See [the proposal](proposal.md) and [the existing baseline](../../../docs/parity.md#cli-compatibility).

The pinned [legacy reader](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/cli/compile.ts#L93-L126) takes the first matching plugin entry. In a standalone experiment with TypeScript 7.1.0-beta, compilation succeeded with an uninstalled named plugin. The parsed options and `--showConfig` retained only its name. Raw JSON preserved the settings in their declaring file, and the extending file's raw data contained only its own keys. Reproduce this in the test suite before relying on config resolution.

## Goals / Non-Goals

Keep one configuration source for project owners. Let CI change policy for one invocation. Preserve one TS7 project, one checker and shared rule decisions. Scope the change to CLI settings and reusable diagnostic options. Leave editor activation, editor preferences, a standalone config file, CSS validation, Closure Safe Types and plugin execution outside #7.

## Decisions

### Resolve configuration as data

Use the already selected project file. Read JSONC with source locations and resolve the effective plugins array through TypeScript-compatible configuration inheritance, including ordered bases, package references and relative paths. Reuse a tested data-only resolver where possible. Record the declaring file for resolving HTML data. No evaluation, module loading of plugins or extra TypeScript program. Keep TS7 authoritative for project membership and recoverable compiler diagnostics. The normalized plugin list alone loses keys, and searching from each input file would mix projects.

An explicit child array replaces the whole inherited array. Use the unique `ts7-lit-analyzer` entry. If only `ts-lit-plugin` is present, give a migration notice and keep the existing TS7 defaults plus flags. The old plugin can coexist without changing the new command's policy. Ignore unrelated plugins. Treat the name as a discriminator only. Keep operational flags on the command line so a dependency on a shared base config cannot redirect a report.

For example, the following project opts into the strict rule profile with one warning override. Running `ts7-lit-analyzer --max-warnings 0 --fail-on-incomplete src` would fail on that warning or an incomplete check. Ordinary `tsc` still performs its own compiler checks only.

```json
{
  "compilerOptions": {
    "plugins": [
      {
        "name": "ts7-lit-analyzer",
        "strict": true,
        "rules": {"no-unclosed-tag": "warn"}
      }
    ]
  }
}
```

### Normalize once at the host boundary

Distinguish omitted Commander options from explicit settings. Validate names, shapes, unknown keys and supported aliases before starting template work. Translate legacy levels and aliases in the CLI. Let core apply the chosen profile and normalized overrides, with explicitly supplied CLI levels taking precedence per ID. Load local HTML data relative to the declaring config and pass a serializable vocabulary to core. Keep command-only state, filenames and legacy configuration syntax out of shared rule code.

Use `securitySystem: "off"` as the sole compatibility value. Reject an enabled legacy policy early so CI cannot claim enforcement. All assignability checks stay on the consumer's TS7 checker. Avoid any new Google Closure runtime or emulation.

### Add positive HTML evidence to the session

Normalize supported HTML Data 1 and 1.1 and global names once. Keep the vocabulary immutable and separate from discovery records. Explicit checker and component evidence still controls actual writes and conversions. Configured names can resolve an unknown-name check without supplying a declaration, converter, registration or type. Reuse core attribute semantics for finite literal choices and boolean presence. Preserve independent gaps. Filtering completed diagnostics in the CLI would miss values, suppression and direct API parity.

For each element combine global and matching tag-local custom attributes, as in the pinned [legacy merge](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/store/html-store/html-data-source-merged.ts#L436-L484). Combine finite text choices by union. Any applicable unconstrained text entry opens the list on that element. Keep tag-local choices off unrelated elements. Custom data cannot relax a verified platform or component constraint.

For a finite set, an expression-only broad string has a known type that permits disallowed values. It gets the same incompatibility as a union with a disallowed literal. An opaque directive has no established output and contributes incomplete coverage. Accumulate those independent outcomes separately so an opaque alternative cannot hide an incompatible one. Preserve the existing treatment of unresolved mixed text.

Explicit event names use the spelling supplied by the caller because event dispatch distinguishes case. The legacy store lowercases names. Document the observable difference for `@ready` and `@Ready`.

### Keep the default batch and stop real work on request

Preserve #49 for all ordinary invocations. With `--fail-fast`, validate the complete selection first, admit its shared scope, then check files in stable order through the existing single-file operation on the same session. Buffer serializable findings and stop at the first file that fails policy. Check equality with the full batch prefix, including later sources supplying registrations. Retain the full selection for metadata, never run later template checks. A successful early stop is a policy failure, distinguishable from a failed analysis. Keep the core's atomic batch contract unchanged.

### Decide status before rendering

Use post-suppression diagnostics and separate issues. Count warnings before applying quiet presentation. The [legacy command](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/cli/analyze-command.ts#L104-L128) filters earlier, which can silently turn off a warning budget. Retain totals and state the failing policy when details are hidden. Keep `--strict` tied to rules. CI can choose `--fail-on-incomplete` independently.

Release the session before publishing a completed report. Render once, write stdout or replace the requested file through a temporary sibling, and remove temporary output on failure. Avoid early truncation, partial append and extra console summaries. Keep operational diagnostics on stderr. A cleanup or publish failure takes precedence over findings.

Collect protected paths and file identities while reading the selected tsconfig, all resolved bases (including overridden ones), external HTML data and the entire validated source selection. Retain them until publication even after an early stop. Check the destination before writing and again before atomic replacement. Compare normalized paths, canonical paths through symlinks and filesystem identities (device and inode where available) for hard links. Reject collisions and failed identity checks with status 2. A missing destination in a valid directory is eligible. Preserve inputs, existing reports and link entries on rejection.

## Risks / Trade-offs

- Configuration inheritance can drift from TS7. Compare effective plugin names against the pinned compiler in fixtures, including replacement and inherited custom data. Reject ambiguous analyzer settings with the originating file and key. Preserve unrelated recoverable compiler diagnostics.
- Early stop serializes checks and can cost more on a clean project. Keep the faster default and compare first-failure and clean runs separately. Count actual rule passes.
- HTML data can overstate certainty. Test collisions, incomplete evidence, dynamic values, competing sessions and real component aliases. No string-based substitute for checker comparisons.
- Output failures can mask diagnostics. Exercise a stale destination, a write failure and late provider failure with the installed command.

## Migration Plan

Keep the existing binary name and dash-separated options. Rename the legacy entry to `ts7-lit-analyzer` or add a separate entry if both tools still run. Document explicit opt-outs and the difference between disabled analysis and a clean check. Remove the entry or override inherited plugins with an appropriate child list to restore the previous default profile. A rollback to the prior binary ignores the new settings and requires removing the new flags.
