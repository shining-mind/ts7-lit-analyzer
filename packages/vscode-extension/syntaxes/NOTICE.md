# Lit template grammar credits

Adapted from [vscode-lit-plugin at a518bf7](https://github.com/runem/lit-analyzer/tree/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/vscode-lit-plugin/syntaxes).

- `vscode-lit-html` supplied the tagged template, string and style injections. See [Microsoft MIT license](vscode-lit-html.LICENSE).
- `vscode-styled-components` supplied the CSS tagged template injection. See [MIT license](vscode-styled-components.LICENSE).

We narrowed the selectors to HTML, SVG and CSS tags and restore each host grammar's template substitutions inside embedded content. We use the installed editor's HTML grammar for HTML and inline SVG, its XML grammar for tagged SVG fragments and its CSS grammar for styles. Styled component helpers and raw tags are excluded.
