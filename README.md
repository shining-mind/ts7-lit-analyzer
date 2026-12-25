# ts7-lit-analyzer

We started `ts7-lit-analyzer` to bring the [runem/lit-analyzer](https://github.com/runem/lit-analyzer) developer experience to TypeScript 7. We aim to preserve the familiar command-line checks and VS Code features for Lit templates while catching more binding errors and reporting fewer false positives.

The key difference is **how we check property bindings**. The original `lit-analyzer` uses `ts-simple-type` to compare simplified representations of the value and property types. We use the TypeScript 7 API to ask TypeScript's own checker whether the value is assignable to the property.

## Key features

- **Template diagnostics** — Check property types, attribute conversions, Boolean bindings and event listeners.
- **Generic components** — The new [`no-missing-generic-element-type-definition` rule](docs/parity.md#generic-element-registration) reports an error when a globally registered generic component lacks an `HTMLElementTagNameMap` entry. TypeScript uses that entry to determine the type arguments for property bindings.
- **SVG** — Check inline `<svg>` and Lit `svg` fragments, including HTML inside `foreignObject`. [Try an icon in the CLI and VS Code](docs/svg.md).
- **Component discovery** — Check local and installed components, including inherited properties. For installed packages, the analyzer reads property types from TypeScript declarations (`.d.ts`) and uses JavaScript implementations and available [Custom Elements Manifests](docs/component-registry.md#declaration-backed-dependencies) (CEM) to recover attribute names and aliases.
- **VS Code IntelliSense** — Complete tags, attributes, properties and events as you type. Hover for types and documentation or jump to the declaration.
- **Styles** — Check embedded CSS and configured SCSS templates. In both templates and standalone CSS and SCSS files, VS Code suggests documented shadow parts in `::part()` and CSS custom properties in `var()`.
- **Shared rules** — Configure rule levels in `tsconfig.json` for both the CLI and VS Code. In CI, set a warning limit or fail when the analyzer cannot complete a check.

## Quick start

### Try the VS Code extension

Download the `.vsix` file from **Assets** on [GitHub Releases](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/releases). Until the first release, you can [build the VSIX locally](#build-from-source).

In the Command Palette, run **Extensions: Install from VSIX...** and select the file. Follow the [extension guide](packages/vscode-extension/MARKETPLACE.md#enable-template-checks) to enable Native Preview and verify the active SDK.

The extension uses the Node.js runtime bundled with desktop VS Code.

- **VS Code** — Desktop version 1.140.0 or later in the 1.x series.
- **TypeScript Native Preview** — Install and enable the extension. We tested version 1.0.2.
- **TypeScript SDK** — Select a compatible version starting at 7.1.0-beta.

### Check Lit templates

The CLI works independently of VS Code. Until the npm package is available, [link the local build](#link-the-cli). Then run this command from your Lit project root.

```sh
pnpm exec ts7-lit-analyzer
```

The CLI finds `tsconfig.json` in the current directory or a parent and scans the current directory recursively. See the [CLI guide](packages/analyzer-cli/README.md) for file selection, report formats and exit codes.

- **TypeScript** — The CLI uses its own copy of 7.1.0-beta.
- **Node.js** — We tested the built CLI on 22.23.4 and 26.12.1. It has no declared minimum version.

## For developers

| Package                                                 | Responsibility                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [cem-analyzer-ts7](packages/cem-analyzer-ts7/)          | Discover components and their public APIs with TypeScript 7.                   |
| [analyzer-core](packages/analyzer-core/README.md)       | Analyze Lit templates and provide shared diagnostics and editor features.      |
| [analyzer-cli](packages/analyzer-cli/README.md)         | Select project files, format reports and set exit codes.                       |
| [vscode-extension](packages/vscode-extension/README.md) | Connect to Native Preview and provide diagnostics and IntelliSense in VS Code. |

### Build from source

Use these tools to build the workspace.

- **Node.js** — 26
- **pnpm** — 12.14.0

Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
```

To package the VS Code extension, run the following command after the build.

```sh
pnpm --filter ts7-lit-extension package:vsix
```

The VSIX appears in `packages/vscode-extension/dist/`.

### Link the CLI

[Build the workspace](#build-from-source) first. From your Lit project root, link the CLI package. Adjust the path if the two repositories are in different directories.

```sh
pnpm link ../ts7-lit-analyzer/packages/analyzer-cli
```

This adds a local dependency to your project's `package.json` and updates `pnpm-lock.yaml` and `pnpm-workspace.yaml`. You can now [run the CLI](#check-lit-templates).

### Run checks

Run the local checks from the analyzer repository root.

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:unit
```

Use `pnpm test:unit`, `pnpm test:integration` or `pnpm --filter @ts7-lit-analyzer/analyzer-cli test` for focused checks. The [test guide](tests/README.md) covers selection and historical comparisons. Use `pnpm test:perf --all --list` to see the [performance scenarios](docs/performance.md) available for both measurements and revision comparisons.

Workspace `pnpm test:integration`, `pnpm test:e2e` and `pnpm test` run real VS Code. Follow the [Native Preview setup](packages/vscode-extension/README.md#native-preview-archive) for Linux or macOS on x64 or arm64. On headless Linux, use `xvfb-run -a pnpm test`. For machines without VS Code use the [desktop-independent checks](tests/README.md#check-without-a-desktop). See [Contributing](CONTRIBUTING.md), [manual editor checks](docs/editor-acceptance.md) and [performance checks](docs/performance.md).

## Scope and plans

The project targets Lit in TypeScript projects, including those that consume JavaScript dependencies. Both tools report incomplete checks separately from errors. See the [rule matrix and known gaps](docs/parity.md) if you use `lit-analyzer` or `runem.lit-plugin`.

Full legacy compatibility, automatic fixes and a public indexing API remain goals. The [architecture guide](docs/architecture.md) explains how the CLI and editor share analysis. [Accepted specifications](openspec/specs/) cover verified behavior, and [changes](openspec/changes/) track proposals and their implementation.
