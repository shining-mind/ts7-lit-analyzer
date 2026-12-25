# Check Lit templates from the command line

`ts7-lit-analyzer` checks Lit bindings in one TypeScript project. It runs independently of VS Code and `tsc`.

## Check your project

[Link the CLI](../../README.md#link-the-cli), then run this command from your Lit project root.

```sh
pnpm exec ts7-lit-analyzer
```

The CLI looks for `tsconfig.json` in the current directory and its parents. By default it checks project files under the current directory, including subdirectories.

| To check                          | Command                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| One file                          | `pnpm exec ts7-lit-analyzer src/counter.ts`                        |
| Files ending in `.ts` under `src` | `pnpm exec ts7-lit-analyzer "src/**/*.ts"`                         |
| A package from the workspace root | `pnpm exec ts7-lit-analyzer --project packages/ui packages/ui/src` |

`--project` selects a configuration. File paths and quoted globs still start in the working directory. Imports can supply types without adding their templates to the report.

For [inline SVG and Lit `svg` fragments](../../docs/svg.md), the default profile catches incompatible property writes and invalid listeners. Add `--strict` to catch misspellings such as `circel` and `viewbox`.

## Configure rules

This `tsconfig.json` enables the [strict profile](../../docs/parity.md#rule-matrix) and treats unknown tags as errors. If you already have a `plugins` array, append the analyzer entry.

```json
{
  "compilerOptions": {
    "plugins": [
      {
        "name": "ts7-lit-analyzer",
        "strict": true,
        "rules": {"no-unknown-tag-name": "error"}
      }
    ]
  }
}
```

The [VS Code extension](../vscode-extension/MARKETPLACE.md#configure-project-rules) shares the profile, rule levels and template tags. TypeScript's own `strict` setting is independent.

For one run, override a rule with `off`, `warn` or `error`.

```sh
pnpm exec ts7-lit-analyzer --rules.no-unknown-tag-name warn
```

### Generic components

Both profiles report `no-missing-generic-element-type-definition` as an error at the registration. [Add the tag to the global `HTMLElementTagNameMap`](../../docs/parity.md#generic-element-registration) so TypeScript can check property bindings. The [migration guide](../../docs/cli-migration.md#register-generic-elements) shows how to lower the severity temporarily and list incomplete checks.

## Run in CI

By default, a check can pass with warnings or incomplete coverage. Use these flags to fail CI on either and print one line per finding.

```sh
pnpm exec ts7-lit-analyzer --max-warnings 0 --fail-on-incomplete --format list
```

### Exit codes

| Code | Meaning                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------- |
| 0    | All limits passed, or analysis was disabled without `--fail-on-incomplete`.                    |
| 1    | Errors or too many warnings. With `--fail-on-incomplete`, gaps or disabled analysis also fail. |
| 2    | Invalid inputs or configuration, or the command could not finish.                              |

### Read or save a report

The default `code` report groups errors by file, followed by warnings. Each finding includes a highlighted excerpt, its rule ID and a one-based UTF-16 range with an exclusive end. An ellipsis in a long file heading stands for omitted directories. The summary counts errors and warnings as problems. A file with both counts once as affected. Checked files also include clean files and files with coverage gaps alone.

In the VS Code integrated terminal, Cmd+click (macOS) or Ctrl+click (Windows and Linux) the first coordinate in a range such as `59:23–59:42` to open the file at that location. Each link carries the full path, even if the heading wraps. The label and source markers are red for errors, yellow for warnings and cyan for incomplete checks. `--no-color` disables styling and links. Reports written with `--out-file` are always plain.

```text
✖ 3 problems (2 errors, 1 warning) · 1 incomplete
Checked 5 files. 2 affected files.
Use --show-incomplete for details.
```

The hint appears only when the report has incomplete checks and hides their details. Use `--show-incomplete` for issue codes, messages and available locations. With `--quiet`, warning details disappear but all totals and exit policies still apply.

```sh
pnpm exec ts7-lit-analyzer --show-incomplete --no-color
```

Use `list` for compact output or `markdown` for a table. Both formats always include coverage details.

```sh
pnpm exec ts7-lit-analyzer --format markdown --out-file report.md
```

Use `--debug` to see the selected project and profile on stderr. Run `pnpm exec ts7-lit-analyzer --help` for command help.

## Migrate a project

The [migration guide for lit-analyzer](../../docs/cli-migration.md) maps legacy settings and flags, explains custom HTML data and shows which CI results can change.
