# Check SVG in Lit templates

Use Lit's `html` for the outer `<svg>` element. Use `svg` for a fragment you plan to insert inside it. The CLI and VS Code recognize both forms without extra configuration.

Save this example as `src/icon.ts` in a Lit project with DOM types enabled.

```ts
import {html, svg} from 'lit';

const radius = 4;
const dot = svg`<circle cx="8" cy="8" r=${radius} />`;

export const icon = html`
  <svg viewBox="0 0 16 16">
    <rect width="16" height="16" fill="white" />
    ${dot}
  </svg>
`;
```

The analyzer checks `circle` in the fragment and `rect` in the inline SVG. A `circle` directly inside an HTML template would be an unknown HTML tag. Inside `<foreignObject>`, you can use HTML elements and custom components. A nested `<svg>` switches back to SVG.

## Try the diagnostics

After [linking the CLI](../README.md#link-the-cli), run these commands from your project root. Both should pass for the example above.

```sh
pnpm exec ts7-lit-analyzer src/icon.ts
pnpm exec ts7-lit-analyzer --strict src/icon.ts
```

Try each edit separately. The same [rule profiles](parity.md#rule-matrix) apply in [VS Code](../packages/vscode-extension/MARKETPLACE.md#configure-project-rules).

| Edit                            | Default | Strict  | Rule                           |
| ------------------------------- | ------- | ------- | ------------------------------ |
| Add `.id=${radius}` to `circle` | Error   | Error   | `no-incompatible-type-binding` |
| Add `@click=${42}` to `rect`    | Error   | Error   | `no-noncallable-event-binding` |
| Rename `circle` to `circel`     | Off     | Warning | `no-unknown-tag-name`          |
| Change `viewBox` to `viewbox`   | Off     | Warning | `no-unknown-attribute`         |

Lit converts `r=${radius}` to attribute text. A property binding such as `.id=${radius}` writes the number directly to a property that expects a string. Use `.id=${String(radius)}` to fix the type error.

With `circel`, both profiles also report incomplete coverage for `r`. The analyzer needs a known element to check that binding. The CLI lists this separately from rule diagnostics. VS Code reports it in Output.

## Pass Boolean values as text

SVG attributes such as `focusable` and `preserveAlpha` use the text `"true"` or `"false"`. Both profiles report `no-boolean-in-attribute-binding` for `focusable=${false}`. Write `focusable="false"` for a constant or `focusable=${String(value)}` for a Boolean variable.

The `?` prefix toggles attribute presence. For example, `?disabled=${false}` removes `disabled` from an HTML input. Removing `focusable` from an SVG element leaves its value unspecified, so use explicit text to set it to `"false"`.

## Try it in VS Code

Open the same file with [template checks enabled](../packages/vscode-extension/MARKETPLACE.md#enable-template-checks). Hover over `circle` to see `SVGCircleElement`. Press F12 on `viewBox` to open its DOM declaration. Shorten `viewBox` to `viewB` and trigger completion. Accepting `viewBox` should preserve the existing value.

## Troubleshoot SVG checks

- **A fragment gets HTML suggestions.** Remove `svg` or its local alias from `htmlTemplateTags`. An explicit entry tells the analyzer to parse that spelling as HTML. There is no `svgTemplateTags` setting.
- **Highlighting and diagnostics disagree.** Analysis follows Lit imports, including aliases, namespace imports, re-exports and `svg` from `lit/static-html.js`. VS Code highlights tags by spelling in TS, TSX, JS and JSX. A renamed import can lose highlighting, while a local function named `svg` can get it even when the analyzer ignores it.
- **Types or links are missing.** Check that the project's TypeScript libraries include `DOM`. Missing declarations can leave type checks incomplete. Go to Definition needs a matching element or member declaration.
- **A valid attribute gets a warning.** Check its casing first. The built-in SVG attribute list covers common names and can miss uncommon ones. Custom HTML data only extends HTML.

The analyzer checks Lit markup and bindings. Standalone `.svg` files, path syntax and geometry are outside its scope.
