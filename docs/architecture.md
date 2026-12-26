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

The [CLI](../packages/analyzer-cli/README.md) checks saved files in a configured project. The [VS Code extension](../packages/vscode-extension/README.md) also sees unsaved edits and can withdraw results as soon as a document changes. Sharing [analyzer core](../packages/analyzer-core/README.md) gives both hosts the same binding decisions for the same project inputs and rule settings.

The discovery engine can run on its own. It describes the public API of a component from registrations, declarations and metadata. Core uses that evidence to check a template. This separation is what lets the analyzer flag a misspelled property even when many templates use the same spelling.

Some responsibilities still overlap. For example, discovery extracts tagged templates and the editor scans text while the project starts up. The [known deviations](known-deviations.md) explain why these paths exist and which changes [#91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91) proposes.

## Shared semantics in analyzer core

A rule and a language feature often ask about the same binding. For example, an attribute can have a public alias that differs from its property name. The diagnostic needs the property's conversion settings, hover needs its documentation and Go to Definition needs the declaration. All three depend on the same mapping from attribute to property.

The target design separates the facts about a binding from the decisions each caller makes. The arrows below show the flow of information within one project snapshot.

```text
Template documents      Component registry      TypeScript checker
         └───────────────────────┼────────────────────────┘
                         Shared Lit semantics
                    ┌────────────┴────────────┐
             Rules and rule engine      Language features
                    │                         │
                Diagnostics       Completion, hover, definition
```

A confirmed attribute name can support completion and navigation even when the analyzer lacks enough information to check a value. Conversely, suppressing a diagnostic leaves the declaration available for navigation. Each caller requests the facts it needs. A completion request need not wait for unrelated checks.

Core shares native, alias and event target evidence across rules and language features. [BD-7](known-deviations.md#bd-7-rules-and-language-features-resolve-some-facts-separately) records that boundary and the native acceptance change still owned by #112.

## How a binding is checked

1. **Select the files to check.** The CLI selects saved files in one configured project. VS Code checks open project files and includes unsaved changes. Other files in the program can supply component types and registrations even if the host never asks to check their templates.
2. **Locate the binding.** The core recognizes Lit tags through imports, aliases and re-exports. It also accepts configured tag names. It builds virtual markup and stylesheet documents and maps their contents to UTF-16 offsets in the original file. Each markup element and its bindings share a namespace. [Lit SVG fragments](svg.md) start in SVG, while HTML templates enter SVG at `<svg>`.
3. **Resolve the target.** The core uses the project's `HTMLElementTagNameMap` or `SVGElementTagNameMap` to distinguish native elements such as HTML and SVG anchors. For custom elements in HTML, the [component registry](component-registry.md) supplies the tag and its members. With lazy discovery, the core requests details for the components the selected templates use. An installed package can supply property types through declarations and attribute names through JavaScript or a Custom Elements Manifest. A type printed in a manifest cannot replace a checker type.
4. **Apply the rule.** A property write can use the setter type even when the getter returns a different type. An attribute binding can depend on how Lit converts text into a property value. Each [rule](../packages/analyzer-core/README.md#adding-a-rule) decides when to report a problem and which source range to highlight.
5. **Return results.** The core separates diagnostics from checks it could not complete. The CLI can fail a run on incomplete coverage. VS Code reports coverage gaps in Output and displays diagnostics in Problems.

Discovery can find a component registered in another file even if the template never imports it. The optional missing-import rule checks static import paths separately. Neither check can prove that the registration module runs at runtime.

### Why a valid binding can look wrong on hover

Suppose `<x-counter>` has a `count` setter that accepts `number | string` and a getter that returns `number`. The binding `.count=${"42"}` passes because the setter accepts strings. Hover over `.count` currently shows only `number`, the getter's return type.

[Issue #100](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/100) proposes showing the write type (`number | string` here) on property bindings. If the write type is unavailable, hover would fall back to the read type when known. That fallback is for display only. The analyzer still reports incomplete coverage when it cannot check the write.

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
