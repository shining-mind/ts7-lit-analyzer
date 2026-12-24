# Component registry

The CLI and VS Code use the registry to find the component behind a tag, resolve its attributes to properties and obtain the types that TypeScript needs to check a binding.

## Role

`cem-analyzer-ts7` discovers public component APIs and maintains the internal registry used for lazy collection. Today, `analyzer-core` exposes a read-only `RegistryView` over the resulting records. Its `RegistrySession` coordinates updates for one TypeScript project. Template analysis uses the same program and checker as discovery.

[BD-6](known-deviations.md#bd-6-framework-neutral-registry-queries-live-in-core) proposes making the view and lookup helpers available directly from discovery. The examples below use the current core API.

A component can come from another file or an installed dependency. Including it in discovery makes its API available to the selected templates. The host still decides which files to check.

For a full index, call `collect` on an eager session. In a lazy session, start with `collectScope` to index the selected files and their dependencies. Calling `collect` alone returns the current view without expanding that scope.

## Key entities

| To find                                           | Use                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A component by tag or declaration                 | `RegistryView.byTagName` or `byDeclarationId`. A miss returns `undefined`.                                              |
| Its public API, registration and source locations | The returned `WebComponentRecord`. Its `declaration` follows the Custom Elements Manifest (CEM) format.                 |
| How the consumer imports the component            | `consumerProvenance` records import paths and export aliases. Re-exports and symlinks can lead to the same declaration. |
| A property's read or write type                   | `memberType` for reads and `memberWriteType` for assignments. A setter can accept a different type from the getter.     |

**Check coverage before interpreting a missing member.** Use `capabilityStatus` separately for registration, semantics, attributes, events, slots and CSS.

| Status          | What to do                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `not-collected` | In a lazy session, pass a list of declaration IDs to `enrich` and look up the record in the returned view.                                 |
| `incomplete`    | Inspect `record.analysis.issues`. You can still use independently verified facts.                                                          |
| `complete`      | Collection finished for this capability. An empty list of documented slots, events or CSS parts leaves their runtime availability unknown. |

## Member configuration

For a Lit property named `readOnly`, use `findProperty(record, 'readOnly')`. To look up its default attribute, use `resolveAttribute(record, 'readonly')`. Attribute lookup matches the recorded spelling exactly.

| Lit configuration                 | Effective attribute                                                         |
| --------------------------------- | --------------------------------------------------------------------------- |
| Default mapping                   | The lowercase property name                                                 |
| Explicit alias                    | The alias replaces the default name and retains its spelling                |
| State or `attribute: false`       | No reactive attribute                                                       |
| Unresolved override in a subclass | The inherited alias is unavailable until discovery can resolve the override |

`memberConfigurations` records the origin and syntax of the mapping, including separate evidence for `type` and `converter`. Discovery never runs a converter. Even when conversion is unknown, the checker can still validate a direct property assignment.

## Declaration-backed dependencies

An installed package may declare a property in a `.d.ts` file and configure its attribute only in JavaScript. For example, a declaration can give `variant` its type while a decorator or manifest maps the attribute `appearance` to it.

| Source                        | What it establishes                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Consumer's TypeScript program | The declaring class, members, checker types and declaration locations                                        |
| Installed JavaScript          | Supported Lit decorators and static property maps, vanilla observed attributes and registrations             |
| Optional local CEM            | Explicit attribute names, field mappings and documentation for a matching package instance, module and class |

Discovery follows verified exports and inherited members, including supported bundled mixins. It inspects JavaScript in a temporary, isolated program without executing package code. Only serializable metadata returns to the consumer. Editing original source through a declaration map leaves the installed API unchanged until the package is rebuilt.

**When sources disagree**, a verified Lit rename or disablement wins. A unique manifest mapping can supply a missing name even when JavaScript is unavailable. Competing aliases with no decisive evidence remain unresolved. A manifest can document a standalone attribute without creating a property or a checker type.

Use `resolveAttribute` for the active mapping. To explain a decision, inspect `bindingEvidence`. A `confirmed` entry supplies a name, `disabled` records a verified opt-out and `unverified` means this source cannot establish the binding. Missing evidence makes no claim.

### Finding a manifest

Discovery reads the `customElements` field in `package.json`. API callers can override the path per package through `metadata.manifests`. Use a relative JSON path inside the resolved package root and CEM schema `1.0.0`. The optional `metadata.allowRead` callback can restrict access further.

| Input                                          | Per file |   Total |
| ---------------------------------------------- | -------: | ------: |
| Manifests per recovery or editor preload       |   32 MiB | 128 MiB |
| Other supplementary package files per recovery |    1 MiB |   8 MiB |

A rejected manifest leaves independent implementation evidence available. A standalone host calls `update` with the current changes to pick up rebuilt artifacts. The editor watches them while the project remains active.

## Early editor documentation

VS Code can show names and descriptions from a local manifest before discovery finishes. These suggestions carry no checker types or navigation targets.

After discovery, the editor keeps documentation that matches the verified class or a verified ancestor. A confirmed mapping replaces a stale alias. A complete inventory of public fields can remove obsolete suggestions. A partial inventory leaves independent documentation available.

## Invariants

- **Identity.** The canonical module path and qualified symbol identify a declaration. Source ranges can move without changing that identity.
- **Views.** Each `RegistryView` is immutable. Lazy enrichment can advance the generation within a snapshot. Use the latest view even if some records keep their identity.
- **Types.** Both sides of an assignability check must resolve in the same project and snapshot. A `SemanticReference` is an opaque key. Only explicitly retained member references can survive a snapshot change. Reacquire expression references after a refresh. CEM type text is for display.
- **Cancellation.** Cancellation before commit preserves the previous view. After commit, the registry returns the new view even if cancellation arrives during cleanup. Native requests may still finish.

## Server snapshot ownership

The CLI uses `createRegistrySession` with its own TypeScript client. An editor host can share one connection across projects through `@ts7-lit-analyzer/analyzer-core/server`. Each project retains its own view and reader lifetime.

1. Connect to the running server with `connectToServer(pipe)`. Ask `defaultProject(fileName)` for the current association before calling `openProject`.
2. Call `refreshProject` with the complete next file selection. Supply `expected` text for open consumers and tracked dependencies, and use `isCurrent` to reject obsolete work. If the selection includes restored disk text, pass only open documents in `metadataOverlays`. Open a new project if the association changes.
3. Publish results only after checking all open consumers against the final generation. A failed refresh leaves the previous program and registry view together. On `ServerSynchronizationError`, recheck the association and allow TypeScript to catch up before retrying.
4. Release individual projects with `project.dispose()`. The connection owner calls `connection.dispose()` to release all remaining projects and close the pipe.

A closed file can still supply declarations or imports to another consumer. Before clearing a previous import issue, check `observedImporters` in the same view as `issues`. An empty issue list alone cannot tell you whether discovery revisited the file.

## Boundaries and intentional differences

- A superclass inside a dependency can retain both its package and canonical module, even through relative imports. Local bases carry a module and built-in bases carry a class name.
- Subclass documentation takes precedence over inherited JSDoc. Slots and CSS parts rely on documentation. Direct `this.dispatchEvent` calls can also supply event information. Discovery does not infer a public API from rendered markup.

## Where to look

See the [core package guide](../packages/analyzer-core/README.md) to start a session and the [architecture guide](architecture.md) for host responsibilities.
