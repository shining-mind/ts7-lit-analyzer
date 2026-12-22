## Why

Lit consumers need style intelligence in templates and component-aware `::part` support in standalone stylesheets. [Issue #9](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/9) also brings CSS findings into the shared CLI and editor policy.

## What Changes

- Validate canonical and configured CSS templates, explicitly configured SCSS templates and safely extracted HTML style bodies.
- Provide mapped completion, hover, definitions, color swatches and color presentations for embedded styles.
- Use project component metadata for selectors, custom properties and shadow parts. Extend the editor's standalone CSS and SCSS support with `::part` completion and documented-part checks.
- Accept the `no-invalid-css` rule in shared settings and CLI overrides, including the deprecated `skipCssChecks` alias.

## Capabilities

### New Capabilities

- `css-intelligence` provides mapped stylesheet features and component-aware part support.

### Modified Capabilities

- `lit-template-analysis` selects explicit SCSS tags and preserves CSS extraction boundaries.
- `lit-binding-rules` executes the reserved CSS diagnostic rule.
- `cli-diagnostics` accepts CSS validation settings and reports CSS findings.
- `vscode-lit-analysis` exposes the CSS results and color providers.
- `editor-host-orchestration` defines a bounded standalone stylesheet metadata path alongside unchanged TypeScript routing.
- `ts7-component-discovery` permits explicit registration indexing on an existing supplied program without a template scope.
- `package-testing` exercises stylesheet features through the installed VSIX and standalone CLI.
- `parity-reporting` records verified CSS coverage and legacy differences.

## Impact

The core owns stylesheet analysis through the pinned Microsoft CSS language service. The CLI uses the common rule path. VS Code maps results to providers and obtains separate stylesheet metadata from the existing configured Native Preview project on demand. Formatting and folding remain separate work.
