# TypeScript 7 Lit Extension

`ts7-lit-extension` connects [analyzer-core](../analyzer-core/README.md) to the TypeScript server managed by Native Preview. It checks Lit templates in open files and provides completion, hover and Go to Definition.

For installation, settings and examples, see [MARKETPLACE.md](MARKETPLACE.md). VS Code displays that guide in the packaged extension.

## Build a VSIX

Run all commands from the repository root with Node 26 and pnpm 12.14.0.

```sh
pnpm install --frozen-lockfile
pnpm --filter ts7-lit-extension... build
pnpm --filter ts7-lit-extension package:vsix
```

In VS Code, run **Extensions: Install from VSIX...** and select the archive in `packages/vscode-extension/dist/`. Each build clears `dist/`, including builds started by `test:providers`.

The packaged guide loads its [demo GIF](media/live-bindings.gif) from GitHub. Make sure the file is on `main` before distributing the VSIX.

## Local verification

Editor tests require a macOS arm64 desktop session, `unzip` and the [pinned Native Preview archive](../../.agents/docs/tooling.md#native-preview-archive). After building, prepare the fixtures and set the archive path in the same shell.

```sh
pnpm perf:setup
export NATIVE_PREVIEW_VSIX=/absolute/path/to/native-preview-1.0.2.vsix
```

| What to check                                 | Command                                                |
| --------------------------------------------- | ------------------------------------------------------ |
| The VSIX you just built, in a clean profile   | `pnpm --filter ts7-lit-extension test:installed`       |
| SDK selection and connection                  | `pnpm --filter ts7-lit-extension probe:native-preview` |
| Diagnostics, completion, hover and navigation | `pnpm --filter ts7-lit-extension test:providers`       |

The first run may download VS Code. Test windows start hidden and can briefly take focus. Set `LIT_TEST_SHOW_WINDOW=1` for a visible run.

For a [manual check](../../docs/editor-acceptance.md), run `pnpm editor:prepare ../lit-editor-check` with a new or empty destination. [Case T23](../../docs/editor-acceptance.md#t23--inline-svg-and-lit-fragments) covers SVG completions, navigation and diagnostics.

### Typing regressions

Run these checks separately on an idle machine.

- `pnpm perf editor-typing` measures how quickly completions respond to edits.
- `pnpm perf editor-discovery` checks whether editing one template triggers unnecessary work in another open file.

## Troubleshooting

Open **Output → TypeScript 7 Lit Analyzer**.

| Message                                         | What to check                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `server.unavailable`                            | Enable Native Preview and [select a compatible SDK](MARKETPLACE.md#enable-template-checks). Confirm that `server.ready` appears. |
| `project.unavailable`                           | Check that the open file belongs to the expected TypeScript project.                                                             |
| `configuration.invalid`                         | Fix duplicate analyzer entries or invalid rules in `tsconfig.json` and save. The editor uses defaults until then.                |
| `analysis.incomplete` or `discovery.incomplete` | Set `ts7LitAnalyzer.logging.level` to `verbose` to identify skipped checks.                                                      |
| `analysis.failed`                               | Save the file. If the error persists, restart the TypeScript server.                                                             |

For stale or slow results, switch logging to `debug` and [trace one edit](../../docs/editor-acceptance.md#read-one-edit-in-output). Review paths and module names before sharing logs.
