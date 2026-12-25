<h1 align="center">TypeScript 7 Lit Extension</h1>

<p align="center"><strong>Type checking, IntelliSense and Go to Definition for Lit templates in VS Code</strong></p>

Change a component's API and see which open templates need an update **before you save**. The extension uses the TypeScript 7 checker to compare property bindings with their declared types.

<p align="center">
  <img src="media/live-bindings.gif" width="740" alt="Removing large from the button’s size type flags size=&quot;large&quot; in app.ts. IntelliSense offers medium and small. Choosing small clears the error without saving either file." />
</p>

[Get started](#enable-template-checks) · [Settings](#vs-code-settings) · [Rules](#rules-at-a-glance)

## What you can do

- **Write templates with IntelliSense.** Complete tags and attributes, type `.` for properties, `?` for Boolean attributes or `@` for events. Choose from valid values when the component declares a set of options.
- **Explore a component.** Hover over a binding for its type and documentation. Press **F12** to jump to the declaration, including inherited properties in installed packages.
- **Edit SVG.** Get diagnostics and IntelliSense in inline `<svg>` elements and [Lit `svg` fragments](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/docs/svg.md).
- **Style a component.** Get suggestions for documented shadow parts in `::part()` and CSS custom properties in `var()`. These work in embedded styles and standalone CSS and SCSS files.

## Enable template checks

You'll need desktop VS Code **1.140.0 or later in the 1.x series** and a compatible TypeScript SDK **7.1.0-beta or newer**.

1. Install [TypeScript Native Preview](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview) in VS Code.
2. Open [GitHub Releases](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/releases). Under **Assets**, download the `.vsix` file for the Lit extension.
3. In the VS Code Command Palette, run **Extensions: Install from VSIX...** and select the file you downloaded.
4. Open a trusted project with `lit` installed and a `tsconfig.json`. Enable `js/ts.experimental.useTsgo` in Settings, reload the window and open a TypeScript file.
5. Run **TypeScript: Select TypeScript Version...** and choose a compatible SDK. If it's missing from the list, set `js/ts.tsdk.path` to the absolute path of your TypeScript package directory and run **TypeScript: Restart TS Server**.
6. Open **Output → TypeScript 7 Lit Analyzer** and look for `server.ready`. Syntax highlighting can appear before the connection is ready.

**Using Native Preview 1.0.2?** Its bundled TypeScript 7.0.2 is too old for template checks. Select a newer SDK in step 5.

## Try a binding

Save this as `example.ts` in your project.

```ts
import {html} from 'lit';

class CounterElement extends HTMLElement {
  count = 1;
}
customElements.define('counter-element', CounterElement);

html`<counter-element .count=${'bad'}></counter-element>`;
```

VS Code underlines `count`. In **Problems**, look for `no-incompatible-type-binding` from `ts7-lit-analyzer`.

```text
Type '"bad"' is not assignable to 'number'.
```

Replace `'bad'` with `2` and leave the file unsaved. The error clears as you type. Hover over `count` to see `number`, then press **F12** to jump to the field.

## VS Code settings

Open **Settings** and search for `@ext:ts7-lit-analyzer.ts7-lit-extension`. Use **User** settings for all projects or **Workspace** settings for this workspace.

| Setting                                       | Default  | When to change it                                                                                                                          |
| --------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ts7LitAnalyzer.analysis.trigger`             | `onType` | `onType` checks unsaved edits as you type. With `onSave`, outdated results disappear and checks wait until you save, open or close a file. |
| `ts7LitAnalyzer.analysis.debounceMs`          | 100 ms   | Increase the pause after your last keystroke to run fewer checks in `onType` mode. Set it to `0` to skip the pause.                        |
| `ts7LitAnalyzer.analysis.maxWaitMs`           | 500 ms   | Set how long continuous typing can postpone a check in `onType` mode. Use at least 1 ms. The check itself can take longer.                 |
| `ts7LitAnalyzer.analysis.maxResidentProjects` | 8        | Lower this to keep fewer projects in memory (minimum 1). The least recently used project may need to reload when you return to it.         |
| `ts7LitAnalyzer.logging.level`                | `normal` | Choose `verbose` for timing, memory and incomplete checks, or `debug` to see how VS Code changes trigger analysis.                         |

## Configure project rules

To share checks with your team and the [CLI](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/packages/analyzer-cli/README.md), add an entry to `compilerOptions.plugins` in `tsconfig.json`. Keep your existing plugins. No separate TypeScript plugin is required.

This example turns on strict Lit checks and makes unknown tags an error.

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

- **`strict`** defaults to `false`. It selects the Lit rule profile independently of TypeScript's `compilerOptions.strict`.
- **`rules`** overrides individual checks. Use `"off"`, `"warn"` or `"error"`. An explicit level wins over the profile.
- **`htmlTemplateTags`, `cssTemplateTags` and `scssTemplateTags`** let you register additional template tags. For example, add `"scssTemplateTags": ["theme.scss"]` to check templates tagged with `theme.scss` as SCSS. Use each name in only one list. Standard Lit imports work without these settings.

Save `tsconfig.json` to refresh open files. If you extend another configuration, your `plugins` array replaces the inherited one.

## Rules at a glance

| What the extension checks                                                                   | Default | Strict  |
| ------------------------------------------------------------------------------------------- | ------- | ------- |
| Type mismatches, invalid Boolean bindings, invalid event listeners and misplaced directives | Error   | Error   |
| Missing global `HTMLElementTagNameMap` entries for generic components                       | Error   | Error   |
| Unclosed tags, invalid CSS and mismatches between Lit property options and TypeScript types | Warning | Error   |
| Unknown tags, properties, attributes and slots, plus missing component imports              | Off     | Warning |
| Unknown event names                                                                         | Off     | Off     |

If **Problems** shows `no-missing-generic-element-type-definition` on a tag registration, [declare the tag in the global `HTMLElementTagNameMap`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/docs/parity.md#generic-element-registration). This lets TypeScript determine the type arguments for property bindings, even when the class has defaults.

To catch misspelled event names, add `"no-unknown-event": "warn"` to `rules`. See [all 24 rules and their default levels](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/docs/parity.md#rule-matrix) for the full list.

## Switching from lit-plugin

Keep [lit-plugin](https://marketplace.visualstudio.com/items?itemName=runem.lit-plugin) if you need the classic TypeScript service. With Native Preview, this extension checks local components and installed packages. In our [VS Code comparison](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/docs/parity.md#choosing-a-vs-code-extension), both extensions caught the counter error above. On a Material Web button, only the TS7 extension flagged a numeric ID bound to the inherited `.value` property and showed that it expects a string.

The extension can warn about a missing component import in strict mode. You still need to add the import yourself. [Auto-imports, other quick fixes and HTML formatting](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/10) are planned.

## Missing results?

- **No template errors** — Check the selected SDK and `server.ready`. For `project.unavailable`, check that your file belongs to the TypeScript project.
- **Results disappear while editing** — If you use `onSave`, save the file. If `analysis.failed` persists, restart the TypeScript server.
- **Only some checks run** — Look for `analysis.incomplete` or `discovery.incomplete` in Output. Set the logging level to `verbose` to see which checks were skipped.
- **Your settings have no effect** — Look for `configuration.invalid` in Output. The editor uses defaults until you fix and save the configuration.

See [troubleshooting](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/packages/vscode-extension/README.md#troubleshooting) and [known limitations](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/main/docs/parity.md).
