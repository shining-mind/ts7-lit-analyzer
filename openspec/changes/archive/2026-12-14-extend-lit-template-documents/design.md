# Design

## Context

The [proposal](proposal.md) covers the remaining extraction and mapping work in [#3](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/3). The engine already returns raw and cooked segments, tag text and declaration evidence, interpolation ranges and expression ranges. Core currently classifies HTML in `template/analysis.ts`, prepares HTML-aware markers in `source-map.ts` and uses parse5 locations and a scanner in `lit-document.ts`. An enclosing mapping is enough for some diagnostics but cannot safely identify replacement text.

The pinned legacy [document parser](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/parse/document/parse-documents-in-source-file.ts) extracts CSS tags and closed root style bodies. Its [plugin](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/ts-lit-plugin/src/decorate-language-service.ts) registers quick fixes. [Formatting is disabled for nested templates](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/vscode-lit-plugin/README.md#L780).

## Goals / Non-Goals

**Goals**

Keep changes local to the core document pipeline and real provider tests. Keep HTML-only consumers source-compatible. Support edits that can be proven local and version-correct.

**Non-Goals**

No CLI flags, settings UI, HTML formatter, code action provider, CSS validation, inline style attributes, SCSS parsing or runtime evaluation. Style extraction supplies no component API or selector metadata. No extra TS7 client, parser for TypeScript, or framework policy in discovery.

## Decisions

### Select a language in core

Copy and validate `htmlTemplateTags` and `cssTemplateTags` from `TemplateAnalysisOptions` once per session. Accept exact simple names and dot-separated identifiers. Reject invalid entries and cross-list overlap, deduplicate within a list. A configured spelling matches the entire recorded tag text, even when shadowed. No suffix, pattern or call matching. A chosen language overrides a different canonical language. An HTML selection preserves a canonical static wrapper's safety checks.

Without a match, retain canonical HTML and static HTML discovery. Resolve CSS to the canonical `css` export of `@lit/reactive-element`'s CSS tag module, including the re-export from `lit`. Verify actual package paths with the installed fixture. A default name list like legacy's would opt unrelated functions into analysis.

### Separate document production from binding checks

Keep `TemplateAnalysisResult.documents` for HTML. Add a separate ordered `cssDocuments` collection with immutable source and virtual extents, mapping segments, file and parent identity, issues and origin (tag or style). Do not send CSS through property enrichment or binding checks. Keep template iteration, classification, document building and edit projection in focused modules. The session owns coordination and publication.

Share raw/cooked mapping and marker identity. Restrict scanner-based attribute separators to HTML. CSS preserves opaque substitutions, including adjacent substitutions and values before units, without validating CSS or evaluating `unsafeCSS`. Compare with Lit's [CSS tag](https://github.com/lit/lit/blob/b17fb14470c69a68205c10b69451883da07f4dde/packages/reactive-element/src/css-tag.ts) and legacy [substitution fixtures](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/test/parser/css-document/css-substitutions.ts). Placeholder spelling is internal.

Use parsed HTML element locations for closed HTML `style` elements with no language override and an omitted, empty or CSS MIME type. Include nested bodies with trustworthy delimiters. Slice between the actual start-tag end and end-tag start, intersect mappings and rebase only the virtual coordinates. Retain the original interpolation indexes. No regex search through raw HTML. Treat missing boundaries or an indeterminate language conservatively. Keep parent HTML structural records, avoid duplicate issues for the same source fact and preserve independent nested tagged templates.

### Limit static substitution to proven element names

Lit [withStatic](https://github.com/lit/lit/blob/b17fb14470c69a68205c10b69451883da07f4dde/packages/lit-html/src/static.ts) combines static values before HTML parsing. A checker type alone cannot supply their text. Use the captured expression node, symbol and declaration provenance to recognize a canonical `literal` with one cooked segment and no substitutions, directly or via one same-file `const` initialized with that literal. Match aliases and reject lookalikes. Require a complete simple element name in an actual tag-name slot and compatible opening and closing syntax. Check the resulting token boundaries and parser locations. Reject injected delimiters, ambiguous positions, fragmentary names and markup-changing raw-text contexts.

For example, with `` const tag = literal`counter-element` `` the following template can target `count`.

```ts
staticHtml`<${tag} .count=${'bad'}></${tag}>`;
```

Represent each proven substitution as protected virtual name text linked to its original interpolation and expression index. Exclude it from dynamic child and attribute bindings. Check the original `'bad'` node through the existing binding path. Leave `unsafeStatic`, mutable values, ordinary strings in tag positions and receiver-dependent alternatives such as Material Web's `this.fieldTag` incomplete. Never choose the first subclass or importer. Uncertainty that can change document structure continues to suppress dependent results for that document, including edits. Independent nested templates survive.

### Map edits atomically

Expose a session operation taking an analysis result, document identity and a batch of half-open virtual UTF-16 ranges with replacement text. Return either the projected source edits or an explicit refusal. Honor cancellation. The caller owns applying changes and rechecking the editor version.

Validate the supplied result against its issuing session and the current registry view. Verify that the document belongs to that result and file, and that the project, snapshot and generation still match. The session's `currentResult` tracks the last analyzed file. Analyzing B after A can replace `currentResult` while A remains valid for edit projection. Use A's own mappings in that case. If analyzing B advances the registry generation through lazy enrichment, reject A's previous result even within the same snapshot. Recheck freshness before returning the batch.

Support replacements, deletions and insertions wholly within exact mapped text. At an edge require one unambiguous source position on the writable side. Accept separate edits around protected spans. Reject overlaps including ambiguous coincident insertions, partial escapes, line continuations, split surrogate pairs, CRLF splits and edits crossing markers, synthetic separators, projected names or template boundaries. A whole-document formatter must first produce local edits.

Check combined replacements and neighboring raw text for newly formed or broken escapes, backticks, `${` and embedded style boundaries. Two separately safe insertions may jointly create a delimiter. Reject unsafe batches without emitting partial edits. Use fixture round trips that apply edits in descending source order and analyze the new source, including nested documents and unchanged raw expression slices.

### Publish against one current view

Retain the existing leased checker, enrichment and cancellation checks. Include language, resolved names, uncertainty and region boundaries in document reuse decisions. A same-length initializer change can alter the effective element while the template record stays identical. Keep native objects and version state outside reusable immutable documents. Validate freshness again before returning results, including edits. Use existing VS Code providers to verify editing and recovery.

## Risks / Trade-offs

- Conservative edits reject some formatting requests → document limits and protect unchanged spans with round-trip tests.
- HTML parsing can recover synthetic elements → require real source delimiters and skip ambiguous regions.
- New classification and mapping work can affect hot paths → benchmark on unchanged inputs and exercise many sibling regions without rescanning the file for each one.

## Migration Plan

Expose additive core APIs and update the static-value regression that currently expects uncertainty for a proven literal. Preserve separate negative tests for unknown substitutions. Update the parity matrix with the verified scope. Existing consumers can continue reading only HTML documents. Roll back the document producers and their public additions together if necessary.
