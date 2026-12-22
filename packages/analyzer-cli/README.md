# Configuring the Lit CLI

The command checks one TypeScript project. Run `ts7-lit-analyzer` from the directory containing the sources, or use the [workspace build](../../README.md#check-lit-templates). With no arguments it scans the working directory. Files, directories and quoted globs resolve there, even when `--project` selects a different tsconfig file or directory. The default project is the nearest ancestor tsconfig, including the current directory. The command checks each eligible project source once. Dependencies and declarations may supply metadata. Explicitly selecting one or passing an unmatched glob fails the invocation.

## Migrate a project

Rename the legacy `ts-lit-plugin` entry in `compilerOptions.plugins` to `ts7-lit-analyzer`, or keep both for separate tools. The standalone command reads data only. There is no plugin to install, and adding settings does not make `tsc` run Lit checks. With only the legacy name the CLI warns once and uses defaults and flags. With both entries it uses the new one. Duplicate analyzer entries or unsupported settings fail before any checks.

For example, save this as `base.json` next to `tsconfig.json`.

```json
{
  "compilerOptions": {
    "plugins": [
      {
        "name": "ts7-lit-analyzer",
        "strict": true,
        "rules": {"no-unknown-event": "error", "no-unclosed-tag": "warn"},
        "htmlTemplateTags": ["view"],
        "cssTemplateTags": ["theme.sheet"],
        "globalTags": ["x-host"],
        "globalAttributes": ["tenant"],
        "globalEvents": ["ready"],
        "customHtmlData": [
          {
            "version": 1.1,
            "globalAttributes": [
              {"name": "tone", "values": [{"name": "dark"}]}
            ],
            "tags": [
              {
                "name": "button",
                "attributes": [
                  {"name": "tone", "valueSet": "extra"},
                  {"name": "busy", "valueSet": "v"},
                  {"name": "ondone"}
                ]
              }
            ],
            "valueSets": [{"name": "extra", "values": [{"name": "light"}]}]
          }
        ]
      }
    ]
  }
}
```

In `tsconfig.json`, add `"extends": "./base.json"`. JSONC comments and trailing commas are supported. Relative and package bases can be combined in an ordered array. A later explicit plugins array replaces the entire previous list. A child `plugins: []` resets it. If any `extends` reference fails to resolve, the command exits with status 2 before analysis and identifies the reference and the file that declares it. This applies even when a later base overrides the settings. Relative bases and local HTML data resolve from their declaring file, so a nested invocation retains the settings. [Configuration tests](test/project.test.ts) cover inheritance and data validation. The [legacy comparison](../../tests/legacy-cli-baseline.test.ts) records the nested invocation difference.

```sh
ts7-lit-analyzer --strict --rules.no-unknown-tag-name off --format list src
ts7-lit-analyzer --max-warnings 0 --fail-on-incomplete --fail-fast --out-file report.txt src
```

The profile comes first. `--strict` or `--no-strict` overrides configured `strict`. Then the CLI applies aliases, configured `rules` and finally explicit `--rules.<id> level` or `--rules.<id>=level` assignments. The last assignment wins for that ID. A single level may also be wrapped in a one-element array in configuration. See the [rule matrix](../../docs/parity.md#rule-matrix) and [suppression behavior](../analyzer-core/README.md#rule-policy).

| Legacy setting or spelling                                           | CLI equivalent or effect                                                                                                                                                                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off`, false, 0                                                      | Disable the rule                                                                                                                                                                                                                          |
| `warn`, `warning`, `on`, true, 1                                     | Warning                                                                                                                                                                                                                                   |
| `error`, 2                                                           | Error                                                                                                                                                                                                                                     |
| `skipCssChecks`                                                      | Disable `no-invalid-css`                                                                                                                                                                                                                  |
| `skipMissingImports`                                                 | Disable `no-missing-import`                                                                                                                                                                                                               |
| `skipUnknownTags`                                                    | Disable `no-unknown-tag-name`                                                                                                                                                                                                             |
| `skipUnknownAttributes`, `skipUnknownProperties`, `skipUnknownSlots` | Disable `no-unknown-attribute`, `no-unknown-property`, `no-unknown-slot` respectively                                                                                                                                                     |
| `checkUnknownEvents`                                                 | Set `no-unknown-event` to warning                                                                                                                                                                                                         |
| `skipTypeChecking`                                                   | Disable `no-invalid-boolean-binding`, `no-noncallable-event-binding`, `no-boolean-in-attribute-binding`, `no-complex-attribute-binding`, `no-nullable-attribute-binding`, `no-incompatible-type-binding`, `no-incompatible-property-type` |
| `externalHtmlTagNames`                                               | Supply global tags when `globalTags` is absent                                                                                                                                                                                            |
| `--noColor`, `--maxWarnings`, `--failFast`, `--outFile`              | Use `--no-color`, `--max-warnings`, `--fail-fast`, `--out-file`. Camel-case flags fail.                                                                                                                                                   |

Boolean aliases apply when true. The CLI rejects editor formatting and suggestion settings and import-depth limits. Leave `securitySystem` absent or set it to `"off"`. TS7 implements no Closure Safe Types policy, so requesting `ClosureSafeTypes` fails explicitly.

## Template identity and HTML data

Canonical Lit imports including aliases remain recognized. Additional tag spellings use simple or dotted identifiers. Assign each spelling to at most one of `htmlTemplateTags`, `cssTemplateTags` and `scssTemplateTags`. Canonical Lit CSS and closed HTML style bodies use CSS. For SCSS, set `"scssTemplateTags": ["theme.sass"]`.

[CSS validation](test/project.test.ts) warns by default and errors in strict mode. Set `skipCssChecks: true` to disable it. Explicit `rules.no-invalid-css` overrides that alias and `--rules.no-invalid-css error` overrides both. One-line and edge-line findings count toward the same limits as other rules. See [legacy differences](../../docs/parity.md).

`customHtmlData` accepts HTML Data 1 or 1.1 objects, local JSON paths, or a mixed array. To move the example into a file, save the nested object as `names.json` next to `base.json` and set `"customHtmlData": "./names.json"`. No URLs or dependency manifests are loaded through this option. Names provide positive evidence without supplying a component registration or property type.

In the example, buttons accept `tone="dark"` and `tone="light"`. A div accepts only `dark`. Custom choices match the exact spelling in static text and expression literals. For example, `tone="Dark"` fails while the built-in HTML keyword `dir="RTL"` is valid. Omitting the local value set opens the button list. Omitting global choices opens it on both elements. Existing platform and component constraints still apply. When a component’s attribute mapping is unresolved, supplying custom choices or boolean presence for that member leaves the check incomplete. The reserved `v` set models boolean presence. An expression of type `string` can violate a finite set and yields an incompatibility. An opaque directive leaves coverage incomplete. [Core tests](../../tests/lit-rules.test.ts) cover these outcomes.

The `ondone` attribute supplies event `done` on buttons. HTML names fold case. DOM event names are case-sensitive, so the global event `ready` admits `@ready` and leaves `@Ready` unknown on a button when the rule is enabled. The pinned legacy command accepts both because its store folds event names.

## CI policies and reporting

| Status | Meaning                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------- |
| 0      | Completed within policy, or explicitly disabled without coverage enforcement                   |
| 1      | Errors, more warnings than permitted, or `--fail-on-incomplete` with gaps or disabled analysis |
| 2      | Invalid input, settings, selection, provider, cleanup, rendering or publication failure        |

`--max-warnings N` permits N unsuppressed warnings. Use a nonnegative safe integer or -1 for unlimited (default). `--quiet` hides warning details and keeps totals, errors, issues and policy failures. The legacy command filtered first, which could mask a budget failure. `--strict` selects rules independently of `--fail-on-incomplete`. With `disable: true`, the CLI reports disabled analysis on stderr, skips selection and leaves any report untouched.

By default the command submits one sorted batch. `--fail-fast` validates all inputs and admits their shared metadata first. It then checks files in order through the first failing file, reports the checked count and skips subsequent template checks. Later files can still supply registrations.

The default `code` report marks source text. `--format list` shows compact entries and `--format markdown` emits tables. Ranges use one-based UTF-16 line and column positions with exclusive ends. `--no-color` suppresses styling. A completed report goes to stdout or exclusively to `--out-file path`, relative to the working directory. A status 0 or 1 report replaces the destination atomically without ANSI styling. Failed runs preserve the previous report. The command protects the full source selection including skipped files, the selected config, every resolved base and external HTML data, including aliases through symlinks or hard links. See the [offline package tests](../../tests/packaging.test.ts).

Operational messages go to stderr. `logging` defaults to `off`. Errors and migration notices always appear. `error` retains failures, `warn` adds operational warnings, `debug` shows project, configuration source, profile, counts and stop reason. `verbose` also shows checked files and phase durations. `--debug` requests at least debug detail.
