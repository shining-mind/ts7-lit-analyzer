# Recovering Lit metadata from declaration-backed dependencies

**2026-12-17 · [#81](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/81) · [#6](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/6) · [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62)**

## Question and result

What can a consumer learn from a package's `.d.ts` files, and when would a Custom Elements Manifest (CEM) or compiled JavaScript help?

A property type can survive while the HTML binding changes. In a TS7 experiment, renaming an attribute produced **byte-identical declarations**. In the published Material Web 2.5.0 package, the manifest matched **247 of 255** enabled attribute mappings identified by a narrow scan of compiled property decorators. Three omitted aliases had identifiable accessors in declarations. Five more sites belonged to local classes inside mixins, which require stronger evidence of ownership.

The [probe](./2026-12-17-declaration-metadata-recovery-probes/run.mjs) measures emitted artifacts and the existing registry. The recovery strategy below is a design decision for future implementation. The probe does not add a CEM reader or a supplementary JS resolver to the analyzer.

## What survives declaration emit

| Fact                                           | What a consumer can retain in declarations                                                                                            | Additional evidence to look for                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Property types, accessors and inheritance      | The consumer's TS7 checker resolves the exposed API. Mixins may emit constructor intersections or return types.                       | Resolve the actual owner before connecting metadata to a member. CEM type text is documentation only.                                 |
| Tag registration                               | `HTMLElementTagNameMap` and preserved `@tag` or `@tagname` can identify a tag. Runtime `define` calls and class decorators disappear. | CEM tag and export references, a supported compiled `customElement` or a verified registry call.                                      |
| Reactive property and attribute name           | A field may carry explicit `@attr` documentation. Its spelling alone cannot establish reactivity, an alias or default lowercasing.    | CEM `attributes[].fieldName` paired with the attribute name, or a verified property configuration.                                    |
| Disabled attributes and state                  | A field may remain public after `attribute: false` or `@state` disappears.                                                            | Explicit negative evidence in the implementation. A missing manifest entry alone proves nothing.                                      |
| Conversion and reflection                      | A declared property type can differ from the inbound attribute conversion. A static map's inferred type can lose literal values.      | Read supported `type`, `converter`, `reflect` and `state` options separately. A verified alias need not imply a known converter.      |
| Static and vanilla configuration               | `static properties` and `observedAttributes` signatures may survive without initializers or getter bodies.                            | Supported literal maps, arrays, accessors and their override order.                                                                   |
| Events                                         | Preserved `@fires` or `@event` can supply names and descriptions. Method bodies and dispatch locations disappear.                     | CEM event metadata or a supported dispatch can supply a name. Checker-backed payload types require evidence in the consumer snapshot. |
| Slots, CSS metadata, descriptions and defaults | Preserved JSDoc can describe these. Build tools can strip comments.                                                                   | CEM can supply individual documented facts. Missing documentation is inconclusive.                                                    |

### Controlled TS7 experiment

The probe emits a synthetic class with a runtime registration, a static Lit property map, an observed attribute with an accessor, and two literal event dispatches. Only `saved` has a JSDoc declaration. Each input is inspected in a fresh standalone eager registry session. The last row adds an explicit tag map to isolate the loss of member metadata from the loss of registration.

| Input                                  | Lookup by `x-sample` | Attributes                | Event names      | Dispatch sites |
| -------------------------------------- | -------------------- | ------------------------- | ---------------- | -------------: |
| Source                                 | Found                | `active`, `public-label`  | `count`, `saved` |              2 |
| Source with only the alias changed     | Found                | `active`, `renamed-label` | `count`, `saved` |              2 |
| Emitted declaration from either source | No match             | —                         | —                |              — |
| Declaration plus tag map               | Found                | None                      | `saved`          |              0 |

The emitted map typed the alias as `string` and reflection as `boolean`. The observed getter returned `string[]`. Neither declaration encoded the actual names. A cache keyed solely by declaration contents would miss this change. A source location that still maps to the right field also cannot establish which alias was built.

### Published package experiment

The probe scans all 328 JS modules and 328 adjacent declarations, including labs, in the [locked fixture](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/28dedc6afb9ec99aab8378118e9e84b9dde51411/tests/fixtures/webcomponents/package.json). It reads the CEM named by `package.json#customElements`. It counts calls in `__decorate` arrays whose local identifier matches a named import from `lit/decorators.js`, including aliases. A property site must target a prototype and have a literal member name. The counts describe syntactic candidates, before binding resolution, access checks or inheritance.

| Observed form                                                                                       |            Count |
| --------------------------------------------------------------------------------------------------- | ---------------: |
| `customElement` / `state` / `property` calls                                                        |    54 / 37 / 256 |
| Default or enabled name / literal alias / disabled / unresolved                                     | 166 / 89 / 1 / 0 |
| Explicit `type` / `reflect` / `converter` options, which can overlap                                |     155 / 47 / 1 |
| Property sites with a same-named member on a same-named top-level class in the adjacent declaration |        251 / 256 |
| Enabled sites matching CEM module path, owner, field and exact attribute name                       |        247 / 255 |

The discrepancy can be reproduced with `--gaps`.

- **Five mixin sites.** `FocusableElement.tabIndex`, `FormAssociatedElement.name` and `.disabled`, and `FormSubmitterElement.type` and `.value` belong to classes local to mixin functions. The corresponding declarations expose mixin functions. A search by field name could attach these facts to the wrong class.
- **Three accessor sites.** `MenuItemEl.typeaheadText`, `SelectOptionEl.typeaheadText` and `SelectOptionEl.displayText` have getters and setters in the declarations. Their compiled configurations specify `typeahead-text` and `display-text`. The respective CEM owners omit those mappings.
- **Negative control.** The compiled configuration of `Dialog.returnValue` explicitly disables the attribute. It is excluded from the 255 enabled sites.

These counts exclude other helper formats and indirect imports. A name match cannot rule out shadowing or establish package identity. The scan does not measure editor coverage, accuracy on arbitrary packages or query latency.

## Consumer experiment in the Extension Development Host

At [`0e54f73`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/0e54f73ecdef228c97e62aa49339a7d7a567efb5), the [host probe](./2026-12-17-declaration-metadata-recovery-probes/host.mjs) builds an ESM library with TS7 and Lit 3.3.2, links it under `node_modules` and opens only the consuming `view.ts`. Separate `types` and `default` exports point at the declaration and implementation. An unregistered base declares `variant: 'compact' | 'wide'` with the attribute alias `appearance` and String conversion. The emitted JS contains the decorator configuration. The emitted base declaration contains no alias. There is no manifest.

The [driver](./2026-12-17-declaration-metadata-recovery-probes/host-driver.mjs) inspects the active server inputs and registry after publication, then invokes VS Code hover, completion and definition providers. A second element with an unfinished `app` prefix avoids filtering out an already assigned attribute.

- **Program.** The server's source list for the dependency contained exactly `base.d.ts`, `cards.d.ts`, `extra.d.ts` and `index.d.ts`. The installed JS and authoring TS files were outside that list.
- **Registry.** All four receivers retained the member on `Base` in `base.d.ts`. None carried a Lit member configuration. Only the JSDoc control had an attribute entry.
- **Properties and diagnostics.** All four property hovers showed the literal union. F12 on `.variant` returned `base.d.ts`. The CLI reported four `no-incompatible-type-binding` errors for the invalid property writes and exited 1. The host published four findings on `variant`. These results establish that the checker can still validate property writes. They do not establish attribute conversion.

| Receiver       | Inheritance or export                            | `appearance` completion | Attribute hover               | F12 on attribute |
| -------------- | ------------------------------------------------ | ----------------------: | ----------------------------- | ---------------- |
| `x-direct`     | Direct subclass                                  |                       0 | Absent                        | None             |
| `x-mixed`      | Constructor intersection with `typeof Base`      |                       0 | Absent                        | None             |
| `x-reexport`   | Subclass exposed through a renamed barrel export |                       0 | Absent                        | None             |
| `x-documented` | Direct subclass with explicit `@attr appearance` |                       1 | Name and description, no type | `cards.d.ts`     |

This records the pre-recovery behavior. Keep the baseline reproducible at the recorded revision when product expectations change. A successful property lookup establishes neither the HTML spelling nor its converter.

## Recovery strategy for the CLI and VS Code

1. **Keep the consumer project authoritative.** Start with normal discovery, including declarations, inheritance and preserved documentation. Preserve the resolved declaration and snapshot. Both operands of every assignability check must come from the consumer's checker. Keep supplementary files out of the consumer program. A temporary JS Program can share the client without opening a resident dependency project.
2. **Consult the optional manifest per missing fact.** Resolve package identity, exports, declaration and owner before merging a field mapping. Preserve provenance and distinguish absent, unresolved, disabled and confirmed facts. A manifest can supply an alias while leaving conversion unknown. An invalid, stale or partial manifest must leave independently verified facts usable.
3. **Inspect targeted installed JS when needed.** Resolve the runtime export for the same package and conditions, following only necessary re-exports and bases. Parse locally without executing code. Verify the decorator's lexical binding, supported helper shape, receiver and member identity. Reject unrelated decorators, shadowed imports, ambiguous bundles and unverified mixin owners. Reuse the semantics of the [Lit strategy](../../packages/cem-analyzer-ts7/src/strategies/lit.ts) and its [option reader](../../packages/cem-analyzer-ts7/src/strategies/lit-options.ts). The current compiled-decorator implementation uses checker identities inside the program. In a closed JS Program, compare each use with its local named import symbol and check the exact module. Distinct unresolved imports can have the same aliased symbol.
4. **Resolve conflicts conservatively.** Lookup order controls cost. A verified current implementation overrides stale manifest metadata, including a changed alias, state or disabled mapping. Respect inheritance and overrides. If freshness or ownership remains ambiguous, withhold the contested fact. Never turn a writable field into an attribute by name alone. Keep verified diagnostics and report incomplete checks through existing contracts.
5. **Keep navigation independent.** Follow a verified declaration map to a local source identifier for Go to Definition. Fall back to the declaration when verification fails. An unbuilt source edit must not change the consumer's runtime metadata.
6. **Invalidate the evidence that changed.** Track manifest, JS, package resolution and navigation inputs separately from the declaration. Recheck affected records after replacement or deletion, including an alias-only rebuild. Keep reads lazy and bounded. Cancel superseded work before publication.

### Feature decisions for #81

The following table defines the proposed outcomes for component-specific evidence. Existing platform attributes and independent diagnostics still apply.

| Evidence                                               | Hover and name completion                                                                               | Definition                                                | Value suggestions and diagnostics                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Declaration field only                                 | Property features follow the checker and visibility rules. No inferred attribute.                       | Property declaration only                                 | Check property writes. Missing reactive evidence cannot prove that a dependency rejects an attribute.         |
| Explicit documented attribute, no proven field         | Show the name and available documentation. Offer the ordinary name.                                     | Exact named JSDoc span if present                         | No converter-dependent choices. Recognize the name and report required but unavailable checks as incomplete.  |
| Verified CEM mapping to a declared field               | Offer the exact alias. Identify the field type as property information when conversion is unknown.      | Canonical field, including its declaring base             | Suppress unproven conversions, toggle candidates and value choices. CEM type text cannot authorize a check.   |
| Confirmed mapping and conversion                       | Retain syntax and modifier. Offer a toggle only with proven Boolean conversion and a compatible target. | Canonical field with the existing named-document fallback | Offer checker-proven literals that round-trip through conversion. Diagnose incompatible writes in both hosts. |
| State, disabled or overridden mapping                  | Suppress that mapping and any displaced alias. Evaluate property access independently.                  | No link through the suppressed mapping                    | No values. Apply unknown-name policy only when absence is established.                                        |
| Ambiguous owner, alias collision or uncertain override | Withhold the disputed mapping. Preserve independent members.                                            | No guessed target                                         | Report affected required checks as incomplete.                                                                |
| Custom or unresolved inbound converter                 | Keep independently confirmed names and documentation.                                                   | Keep an independently verified target                     | Do not run converter code or assume a primitive conversion.                                                   |

An explicit mapping can describe an attribute backed by a readonly field. It never grants property write access. Private and protected members cannot become public properties through supplemental data. Resolve author-declared aliases exactly and lowercase only a proven implicit Lit name. Evaluate overrides from the declaring base through the receiver. An unresolved nearer override can suppress inherited evidence.

### Alternatives and costs

The pinned legacy [external-library policy](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/default-lit-analyzer-context.ts#L265-L269) [copies eligible declaration properties into attributes](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/parse/convert-component-definitions-to-html-collection.ts#L53-L62). Applying that heuristic to the sample could suggest `plain`, `hiddenValue` and `pending`, and invent `variant` in place of `appearance`. This is a source comparison. No legacy editor session was run. Reject even an editor-only same-name fallback because its suggestions could disagree with CLI checks. Strict omission remains appropriate when all available evidence is insufficient, but would lose the three verifiable accessor aliases above if used instead of targeted recovery.

An optional manifest can amortize parsing across consumers of one package. An independent JS lookup costs resolution, reads and parsing per required runtime module. A declaration-only install may have neither. Respect workspace trust, local package boundaries and export conditions. A symlink may change the resolved package identity. A same-stem file or matching label cannot prove that identity. Track positive and negative lookups so a newly installed artifact can repair a previous miss. Count repeated work and cache hits in implementation benchmarks. No latency benefit is inferred from these counts.

## Temporary Program experiment

On Native Preview 1.0.2 with TS7 7.1.0-beta the server connection accepted
`createSnapshot` with a separate synthetic JS Program and a closed filesystem.
With framework declarations available the existing strategies recovered
`appearance`, excluded `pending` and recognized a bootstrap registration.
With the declarations omitted, dereferencing both decorator imports returned
the same unknown symbol. Their local checker symbols stayed distinct in
source and emitted JS. The Lit strategy now uses those direct bindings for
supplementary analysis. An unresolved re-export cannot prove that origin.

The experiment retained the consumer snapshot across a cancellation, two
overlapping builds and replacements. All ten temporary snapshots were released.
Consumer identity and membership stayed unchanged. The matrix below verifies
both decorator forms with the production path. The [workload](../../tests/performance/metadata.ts)
observes the TS7 client and actual Program creation and disposal.

## Verification scope

[#81](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/81) owns the evidence policy and feature decisions. [#6](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/6) owns the optional manifest reader. [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62) owns consumer integration, supplementary JS and navigation.

The [implementation scenarios](../../tests/declaration-metadata.test.ts) cover discovery, registry, template analysis and CLI diagnostics. Verify direct inheritance, constructor intersections, shadowing, partial and stale CEM, conditional exports, symlinks, missing files and cancellation. Decide how to verify CEM freshness economically and which additional emit formats can be supported. Compare cold and warm runs with shared dependencies, recording supplementary reads and project counts. Repeat the CLI and host experiment after recovery, including missing and stale files. These baseline checks do not prove post-recovery parity.

## Reproduce

The probe gave identical results with the core and discovery sources at [`31619f2`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/31619f2d1876a0c6458016a7975cd68123c99fe8) and the working copy with pending #8 changes. Run from the repository root with Node 26.12.1 and pnpm 12.14.0. TS7 7.1.0-beta emits the sample and powers the registry. The pinned legacy fixture supplies TypeScript 5.2.2 solely for package syntax traversal. The probe strips unsupported CSS import attributes before parsing and checks for parse errors.

```sh
pnpm install --frozen-lockfile
pnpm fixtures:reference
pnpm fixtures:legacy
pnpm --filter @ts7-lit-analyzer/analyzer-core... build
node docs/research/2026-12-17-declaration-metadata-recovery-probes/run.mjs --gaps
```

The sample is emitted in a temporary directory and removed on exit. The probe reads the published package without loading its runtime modules.

For the consumer experiment, use macOS arm64 with the [pinned Native Preview archive](../../packages/vscode-extension/README.md#native-preview-archive) in `NATIVE_PREVIEW_VSIX`. The helper verifies Native Preview 1.0.2 and uses VS Code 1.140.0 in a separate background profile with the workspace TypeScript 7.1.0-beta SDK. After the fixture setup above, run the following from the repository root.

```sh
pnpm build
# Declaration-only control
node docs/research/2026-12-17-declaration-metadata-recovery-probes/host.mjs
# Current implementation with the installed JS and a manifest
node docs/research/2026-12-17-declaration-metadata-recovery-probes/host.mjs --matrix
node docs/research/2026-12-17-declaration-metadata-recovery-probes/host.mjs --matrix --documented
```

The launcher removes the temporary package, consumer, profile and installed test extension on exit. The CLI and Extension Host analyze the fixture without importing its runtime code.
