# Lit analysis with TypeScript 7

The CLI and VS Code extension use the same rules to check Lit templates. For property bindings, both ask the TypeScript 7 checker whether the expression is assignable to the target property.

## Goal and scope

The analyzer checks Lit templates in TypeScript projects. It discovers component APIs from source files and installed dependencies, including declarations and JavaScript. Discovery reads code without executing it.

The first release targets the developer experience of `lit-analyzer` and `lit-plugin`. JavaScript-first projects, full support for frameworks beyond Lit and a browser host are outside its scope. The [compatibility guide](parity.md) distinguishes verified behavior from remaining gaps.

## Architecture

Arrows show workspace dependencies. Each host calls the core independently.

```text
analyzer-cli     ──┐
                   ├──▶ analyzer-core ──▶ cem-analyzer-ts7
vscode-extension ──┘
```

| If you need to change…       | Start in           | Responsibility                                                                                     |
| ---------------------------- | ------------------ | -------------------------------------------------------------------------------------------------- |
| Which files a command checks | `analyzer-cli`     | Select a project and files, apply command-line overrides, format reports and set the exit status.  |
| When VS Code updates results | `vscode-extension` | Track open documents, route them to projects, schedule checks and display results.                 |
| What a binding means         | `analyzer-core`    | Index components, parse templates, run rules and compute completion, hover and definition results. |
| What a component exposes     | `cem-analyzer-ts7` | Discover registrations, inherited members, attribute mappings and documentation.                   |

The discovery engine can also run independently. When the core embeds it, discovery and template analysis use the same TypeScript program. The engine has no workspace dependencies.

Some responsibilities still overlap. Discovery currently extracts tagged templates, classifies template edits, performs some assignability checks and records work across packages. The extension scans template syntax to decide whether a request can wait for startup. The [known deviations](known-deviations.md) describe the intended boundaries and the behavior to preserve when moving this work.

## How a binding is checked

1. **Select the files to check.** The CLI selects saved files in one configured project. VS Code checks open project files and includes unsaved changes. Other files in the program can supply component types and registrations even if the host never asks to check their templates.
2. **Locate the binding.** The core recognizes Lit tags through imports, aliases and re-exports. It also accepts configured tag names. It builds virtual markup and stylesheet documents and maps their contents to UTF-16 offsets in the original file. Each markup element and its bindings share a namespace. [Lit SVG fragments](svg.md) start in SVG, while HTML templates enter SVG at `<svg>`.
3. **Resolve the target.** The core uses the project's `HTMLElementTagNameMap` or `SVGElementTagNameMap` to distinguish native elements such as HTML and SVG anchors. For custom elements in HTML, the [component registry](component-registry.md) supplies the tag and its members. With lazy discovery, the core requests details for the components the selected templates use. An installed package can supply property types through declarations and attribute names through JavaScript or a Custom Elements Manifest. A type printed in a manifest cannot replace a checker type.
4. **Apply the rule.** A property write can use the setter type even when the getter returns a different type. An attribute binding can depend on how Lit converts text into a property value. Each [rule](../packages/analyzer-core/README.md#adding-a-rule) decides when to report a problem and which source range to highlight.
5. **Return results.** The core separates diagnostics from checks it could not complete. The CLI can fail a run on incomplete coverage. VS Code reports coverage gaps in Output and displays diagnostics in Problems.

Discovery can find a component registered in another file even if the template never imports it. The optional missing-import rule checks static import paths separately. Neither check can prove that the registration module runs at runtime.

## Project and snapshot ownership

| Host    | TypeScript connection                                                                 | Project lifetime                                                                                                      |
| ------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| CLI     | The core starts a TypeScript client for the registry session.                         | The CLI disposes the session when the command finishes.                                                               |
| VS Code | The core connects to the API pipe of the server managed by TypeScript Native Preview. | Projects share the connection. Each has its own registry, template session and access to a specific program snapshot. |

**Both types in an assignability check must come from the same project and snapshot.** A snapshot identifies a version of the TypeScript program. A registry generation identifies the component information available for that version. Loading more member details can advance the generation without changing the snapshot.

A batch checks its files against one final generation. If a competing refresh replaces that view, the old operation cannot publish its results. The core keeps the snapshot alive until pending reads finish, even if the caller cancels the request. A new snapshot resolves any reusable member references through its own checker.

### Continuous editor observation

An unsaved change to a component's public type can invalidate a binding in another open file. The extension tracks the documents and dependencies that contribute to each project, including changes on disk.

- **On edit**, the extension withdraws stale results. With `onType` it schedules checks as you type. With `onSave` it waits until you open, close or save an eligible file.
- **Before analysis**, the core checks that the server's program reflects the expected inputs. An edit confined to one template can reuse existing component information. Changes to imports, registrations or public types can require a wider check. If the extension lost track of changes, the analyzer verifies the project's inputs again before reusing results.
- **Before publishing**, the extension checks project ownership and document versions again. It discards stale replies. An early completion can be available while diagnostics are still pending.

To investigate an unexpected refresh, [trace one edit in Output](editor-acceptance.md#read-one-edit-in-output).

### Project rule configuration

Both hosts read the `ts7-lit-analyzer` entry in `compilerOptions.plugins` as configuration. They share the rule profile, overrides and template tag lists. The CLI also accepts command-line overrides and custom HTML data. VS Code settings control scheduling and logging.

Invalid rule settings stop the CLI. VS Code logs `configuration.invalid` and uses defaults for the affected project until the configuration is fixed and saved.

## Testing and packaging

- **Shared behavior.** The cross-host tests compare CLI diagnostics with VS Code Problems on the same saved project. The [editor checks](../packages/vscode-extension/README.md#local-verification) also exercise unsaved changes in an isolated Extension Development Host.
- **Distribution.** Packaging tests install the package archives in a standalone project and the VSIX in a clean editor profile. The VSIX bundles the core, discovery engine and TypeScript JavaScript client. Native Preview supplies the server.
- **Performance.** Use the [measurement guide](performance.md) to compare work and latency before and after changes to discovery, analysis or editor updates.

## Planned work

Lit quick fixes, tag renaming, formatting, folding, automatic tag closing and a public indexing API remain planned. See the [accepted specifications](../openspec/specs/) for current requirements and [OpenSpec changes](../openspec/changes/) for proposals and implementation tasks.
