# Known boundary deviations

These cases describe where the current implementation differs from the intended boundaries within and between packages. The design keeps discovery independently usable and lets core share its TypeScript program with discovery through the embedded API.

[Issue #91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91) tracks the original five cases, regression coverage and performance checks. BD-6 through BD-11 cover additional proposals for the registry, shared Lit semantics, CLI configuration and outcomes, completion and navigation. The [accepted discovery contract](../openspec/specs/ts7-component-discovery/spec.md#requirement-generic-discovery-operations-after-binding-migration) still guarantees standalone template extraction and assignability. Changing those entry points requires a coordinated OpenSpec proposal.

## Target boundary

| Package            | Proposed responsibility                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `cem-analyzer-ts7` | Discover public component APIs, maintain the registry and expose framework-neutral views, lookups and coverage information.        |
| `analyzer-core`    | Coordinate project sessions, analyze Lit templates and bindings, provide shared language features and coordinate analysis tracing. |
| `analyzer-cli`     | Parse command-line inputs, select files, apply overrides, evaluate command failure policy and report results.                      |
| `vscode-extension` | Manage the editor connection, document lifetimes, scheduling and presentation.                                                     |

The purpose of a type check determines where it belongs. Discovery can use the checker to establish what a component exposes, including inherited members. Core uses the same checker to decide whether a consumer can write a particular value to a member.

## BD-1: Consumer template extraction lives in discovery

**Today.** `DiscoverySession.extractTaggedTemplates` resolves tags, records static segments and expression ranges, and caches the result per snapshot. Core uses those records to build markup documents for HTML and SVG and stylesheet documents for CSS and SCSS. The [discovery session](../packages/cem-analyzer-ts7/src/session/session.ts) also registers expression nodes by source range during extraction. Without those registrations, a later lookup can trigger another traversal of the entire file.

**Proposed change.** Core would own extraction, its public types and its cache. A single traversal under the existing checker lease could resolve repeated tags once and register expression nodes at the same time. Reusing parsed documents across snapshots depends on preserving aliases, nested templates, raw and cooked segments and exact UTF-16 ranges.

## BD-2: Discovery classifies template edits

**Today.** `observedBindingEdit` uses the previous and current checkers to establish whether a template edit can change the tag's result type. A safe edit can shift source ranges without rebuilding the project index. The [edit classifier](../packages/cem-analyzer-ts7/src/templates/method-edit.ts) needs access to both snapshots while the old one is still valid.

**Proposed change.** Core would classify edits to static text and substitutions. Discovery could relocate records using verified ranges without inspecting tagged templates or call signatures. Nested templates and ambiguous signatures complicate that decision. An unsafe classification could leave the incremental index out of sync with fresh discovery.

## BD-3: Discovery exposes general-purpose type queries

**Today.** [SnapshotSemantics](../packages/cem-analyzer-ts7/src/semantics/snapshot-semantics.ts) combines a checker and snapshot-local references with expression lookup and assignability. The class is internal. The [standalone session](../packages/cem-analyzer-ts7/src/session/session.ts) exposes these operations through opaque references. The embedded API gives core access to the captured checker through [SnapshotAccess](../packages/cem-analyzer-ts7/src/session/project-context.ts).

Three paths use assignability for different purposes.

| Path                                                                                                      | Current behavior                                                                                        | Intended owner            |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| [Registry query](../packages/analyzer-core/src/session.ts)                                                | Delegates a comparison of two references to `DiscoverySession.isAssignable`.                            | Core for consumer queries |
| [Lit property binding](../packages/analyzer-core/src/template/rules/no-incompatible-type-binding/rule.ts) | The rule already checks the expression against the write type directly with the captured checker.       | Core                      |
| [Installed mixin recovery](../packages/cem-analyzer-ts7/src/recovery/mixin.ts)                            | Checks whether the declared base satisfies the mixin's constraint as one part of verifying inheritance. | Discovery                 |

**Proposed change.** Move consumer expression lookup and general-purpose comparisons into core using the existing embedded context. Discovery retains member type resolution, reference ownership and internal checks needed to recover public API facts. The mixin check must work for standalone callers even when no template is analyzed. This narrows the original BD-3 proposal in [#91](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/91), which also proposed moving that check.

## BD-4: Discovery owns analyzer-wide tracing

**Today.** Discovery's [tracing module](../packages/cem-analyzer-ts7/src/work.ts) uses `AsyncLocalStorage` to attribute work across discovery, template analysis and editor callbacks. A batch can receive another request from a separate callback. Those reads still count toward the batch that owns the snapshot.

**Proposed change.** Core or a shared instrumentation package would own tracing and callback binding. Standalone discovery would accept an optional observer. The main challenge is preserving attribution across nested, overlapping and cancelled operations without wrapping TypeScript program objects or changing their prototypes.

## BD-5: Cold-only template admission lives in the VS Code host

**Today.** Before the first verified template range exists, `possibleTemplate` scans tokens to decide whether a request can wait for startup. This check cannot establish that the tag belongs to Lit or authorize a result. The host imports the TypeScript scanner at runtime even though the extension lists TypeScript as a development dependency. The bundle includes the scanner.

**Proposed change.** [The scanner](../packages/vscode-extension/src/host/feature-startup.ts) only needs the document text and cursor offset. A synchronous helper in core could take those inputs and replace the host's runtime scanner imports. It could recognize unfinished literals and nested substitutions without a server call. The editor would retain the five-second wait limit, document identity checks, cancellation and save-only behavior.

## BD-6: Framework-neutral registry queries live in core

**Today.** Discovery's [registration index](../packages/cem-analyzer-ts7/src/registry/registration-index.ts) tracks project-wide registrations. Its [component registry](../packages/cem-analyzer-ts7/src/registry/component-registry.ts) manages lazy scope, enrichment and record reuse. Core builds a read-only [RegistryView](../packages/analyzer-core/src/registry.ts) over the same records, indexing them by tag name and declaration ID. A standalone documentation generator currently needs core or its own lookup code to resolve an attribute alias to a declared property.

**Proposed change.** Expose `RegistryView`, `createRegistryView` and the framework-neutral queries from `cem-analyzer-ts7`. These include member, property, attribute, event and slot lookups, declaration and superclass references, and coverage status. Re-export them from core so existing callers can keep their imports.

The [registry session](../openspec/specs/component-registry/spec.md#requirement-discovery-backed-registry-session) stays in core. It coordinates the TypeScript context, scope, overlays and disposal. Core also keeps `componentEntry`, which combines verified component records with provisional manifest documentation for language features. The documentation alone cannot establish a binding target.

A published view must remain usable after the internal registry advances. The two indexes can therefore have separate lifetimes. Moving the view must preserve record identity, snapshot and generation information, and reuse of unchanged lookup positions. Core's [template evidence cache](../packages/analyzer-core/src/template/semantics/evidence.ts) relies on that reuse. The migration needs an OpenSpec change covering the standalone API, compatibility exports and [registry lookup behavior](../openspec/specs/component-registry/spec.md#requirement-component-lookup-by-tag-and-declaration-identity).

## BD-7: Rules and language features resolve some facts separately

**Resolved in [#129](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/129).** The [rule engine](../packages/analyzer-core/src/template/rule-engine/runner.ts), [completion and hover](../packages/analyzer-core/src/template/markup-features.ts) and [definition](../packages/analyzer-core/src/template/markup-definition.ts) consume shared target evidence. Registry operations remain on opaque references in [core semantics](../packages/analyzer-core/src/semantics.ts), while the [binding context](../packages/analyzer-core/src/template/binding-context.ts) supplies the captured checker and expression nodes to [Lit template semantics](../packages/analyzer-core/src/template/semantics/).

| Question                         | Shared resolution                                                                                                                                                                                                                                                     | Remaining boundary                                                                                                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is this a known HTML attribute?  | [Target resolution](../packages/analyzer-core/src/template/semantics/targets.ts), completion and hover share the [semantic HTML vocabulary](../packages/analyzer-core/src/template/semantics/html-data.ts). Ordinary and prepared queries receive session-local data. | A legacy recognition gate still limits accepted native names and reflections. [#112](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/112) owns that acceptance change. |
| Which member backs an attribute? | `AttributeTarget` carries the effective alias resolution and backing field to diagnostics, completion, hover and definition.                                                                                                                                          | Write evidence stays setter-based; hover retains its getter read type and generic receiver boundary.                                                                               |
| Is an event known?               | `Targets.event` distinguishes `known`, `missing` and `unavailable`. [The rule](../packages/analyzer-core/src/template/rules/no-unknown-event/rule.ts) warns only for `missing` and records active-check coverage for `unavailable`.                                   | Eligible CEM completion and hover remain independent of the rule and may coexist with its diagnostic.                                                                              |

**Remaining native example.** With strict rules, the same core session can suggest `datetime` on `<time>` and `srcset` on `<img>` and show both on hover, yet report `no-unknown-attribute` and `unknown-template-member` for both bindings. This occurs with eager and lazy discovery.

```ts
import {html} from 'lit';

declare const value: string;
html`<time datetime=${value}></time><img srcset=${value} />`;
html`<time datetim=${value}></time>`;
```

The typo `datetim` provides a control. It receives the same warning today, but the analyzer neither suggests it nor shows attribute documentation for it. After #112, only the typo should produce the unknown-attribute warning.

The semantic vocabulary indexes the generated HTML data once and supplies target resolution, completion, hover and value choices. Separate sessions retain separate vocabularies. The existing native recognition gate deliberately preserves the `datetime`, `srcset` and `datetim` outputs above, so #112 can change that gate without migrating the editor call sites again.

Read and write types remain distinct. [#100](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/100) owns any separate change to hover presentation. Shared facts preserve the [current accessor behavior](../openspec/specs/lit-template-analysis/spec.md#scenario-asymmetric-accessor-write-type), [independent feature eligibility](../openspec/specs/lit-template-analysis/spec.md#requirement-independent-eligibility-of-recovered-html-features) and [bounded reuse](../openspec/specs/lit-template-analysis/spec.md#requirement-bounded-current-analysis-for-feature-queries).

## BD-8: Core interprets command-line spellings of rule levels

**Origin.** [The original CLI implementation](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/88) used a local `level` helper for both project values and command-line arguments. [The shared settings refactor](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/2373dfabddedf7f9634bb04b57dcc5ebad6804aa) moved that helper into core as `ruleLevel`, including its `cli` flag. Sharing project settings lets the [CLI](../packages/analyzer-cli/src/config.ts) and the [server used by VS Code](../packages/analyzer-core/src/server/profile.ts) resolve the same rule profile independently. Only the CLI needs to translate command-line arguments.

**Compatibility audit for [#10](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/10).** At `5e0a4b2`, the [CLI option parser](../packages/analyzer-cli/src/options.ts) was the only repository caller passing a third argument to [`ruleLevel`](../packages/analyzer-core/src/project-settings/index.ts). Its optional Boolean was present in the type declarations of the packed `./project-settings` subpath. An offline client compiled and ran against those archives. With `true`, the strings `"false"`, `"true"`, `"0"`, `"1"` and `"2"` also worked inside single-element arrays. Omitting the switch or passing `false` rejected those strings. Typed values worked in all modes.

**Migration in [#130](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/130).** The host converts its exact command-line tokens before calling the two-argument validator. [Migrate programmatic callers](cli-migration.md#update-a-host-using-rulelevel) before upgrading. No compatibility branch in core can enable CLI spellings in saved projects. Shared aliases, profile selection and [override precedence](../openspec/specs/cli-diagnostics/spec.md#requirement-explicit-configuration-compatibility) stay in place. The separate proposal to remove eight aliases belongs to #10.

## BD-9: CLI outcome calculation is split across modules

**Resolved in [#131](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/131).** The [analysis loop](../packages/analyzer-cli/src/analysis.ts) counts errors, warnings and coverage issues as each file completes. The [CLI policy](../packages/analyzer-cli/src/outcome.ts) records every reason for failure, including the warning limit when exceeded. Early termination, logging, [rendering](../packages/analyzer-cli/src/report.ts) and the [check command](../packages/analyzer-cli/src/commands/check.ts) share that result. Previously the renderer recounted warnings and the command scanned for errors again.

The command sets the policy status after publication. An execution failure, a failed file replacement or a closed stdout pipe takes precedence and returns status 2. Disabled analysis bypasses publication.

**Regression case.** In the [early termination scenario](../openspec/specs/cli-diagnostics/spec.md#scenario-earlier-consumers-need-later-metadata), file A has one warning, B has two and C registers a component used by A. With `--fail-fast --max-warnings 1`, the CLI checks A and B, counts three warnings and exits `1`. Adding `--quiet` hides the warning details while preserving all three outcomes. This also applies to the grouped code report in [#106](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/106).

## BD-10: The host recognizes Lit completion prefixes

**Today.** [NameContinuation](../packages/vscode-extension/src/host/name-continuation.ts) watches typing and caret changes so VS Code can retry completion when a user types faster than the first request. It uses core's `isMarkupCompletionName` but also interprets `.`, `?`, `@` and whitespace, recognizes the start of an attribute value and checks which characters extend it. A disagreement with core can suppress a useful retry or schedule one in the wrong context. Core still supplies the candidates and replacement ranges.

**Proposed change.** Share the syntax checks with core's completion logic through synchronous functions over text and offsets. These checks should require no server request and provide only enough information to schedule a retry. VS Code retains caret tracking, timers, cancellation, trigger preferences and the decision to reopen the suggestion list after checking the current result.

**Regression cases.** In a component fixture with an event named `item.change`, type `@item.ch` while the first request is pending. The internal dot must preserve the event context. Accepting the suggestion must keep exactly one `@`. Moving the caret away must prevent a late list. Also [type an unclosed attribute quote](../openspec/specs/vscode-lit-analysis/spec.md#scenario-quotes-are-not-automatically-paired) before another attribute on the next line. Accepting a value must preserve that line and avoid a second trigger. The [rapid typing contract](../openspec/specs/vscode-lit-analysis/spec.md#requirement-current-binding-suggestions-during-rapid-typing) applies even when the previous request finishes late.

## BD-11: The host resolves declaration maps

**Today.** Core supplies canonical definition targets and [verifies mapped locations](../packages/analyzer-core/src/server/locations.ts) against declaration and source syntax. The extension [decodes declaration maps](../packages/vscode-extension/src/host/declaration-map.ts), [selects candidate locations and fallbacks](../packages/vscode-extension/src/host/declaration-navigation.ts) and builds VS Code links. Another editor would have to repeat the mapping and fallback logic to reach the same source declaration.

**Proposed change.** Let core resolve each canonical target to a verified source file and UTF-16 ranges, retaining the original declaration as its fallback. Use host-supplied access to current local files. Keep [allowed roots, live buffers and file freshness checks](../packages/vscode-extension/src/host/navigation-files.ts) in the host, along with final request validation and conversion to `DefinitionLink`. A map can improve navigation only after the declaration is known. It cannot establish a binding or grant access to another file.

**Regression cases.** For an inherited `Base.variant` exposed as `appearance`, F12 on either binding should select the same original identifier and preserve the full field range. If the mapped field is renamed without a rebuild, keep the declaration link even if another class still has a field named `variant`. With several named JSDoc targets, one bad map must leave the other verified links intact. Preserve the [verified local mapping contract](../openspec/specs/vscode-lit-analysis/spec.md#requirement-verified-local-declaration-map-targets) for each target independently.

## Which changes depend on each other

Template extraction, edit classification and expression lookup share source ranges and snapshot lifetimes. Moving them together reduces the risk of indexing a file twice or losing access to the previous checker. Tracing has a separate constraint around asynchronous attribution. The startup scanner can move independently because it only needs text and an offset. Its main risk is delaying the first request after window restore.

BD-7 can use the current registry interface while BD-6 changes where it is exported. Shared resolution works through that interface regardless of which package owns the index. The CLI settings and outcome changes are independent of the registry changes.

BD-5 and BD-10 can share text scanning utilities, but waiting for startup and retrying completion have different triggers. Neither requires BD-11, which starts from an already resolved definition.

A template edit can shift source ranges while leaving every component declaration unchanged. A second traversal or an unnecessary index rebuild could produce the same diagnostics at a higher cost. In the [recorded editor measurements](research/2026-12-21-performance-report.md#work-per-edit), the analyzer checked the changed file's metadata twice and skipped import resolution and dependency JavaScript parsing. Work counters make that difference visible even when the response time barely changes.

The [editor invalidation decisions](research/2026-12-21-editor-invalidation-decisions.md) explain when component records can survive an edit. The [snapshot lifetime](architecture.md#project-and-snapshot-ownership) explains why pending readers can finish while the editor discards obsolete results.
