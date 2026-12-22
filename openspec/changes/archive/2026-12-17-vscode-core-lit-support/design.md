# Design

## Context

The baseline is [#79](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/79) on `main`. The verified #49 batch contract and the still-active #70 and #71 changes apply together. Preserve their admission, lease, cancellation, publication and selective invalidation behavior even if those changes move to the archive during #8.

The extension manifest contributes settings only. The VSIX excludes everything except named files and its installation test checks exact contents. `LitProviders` derives a dot prefix from one editor line, requests property DTOs and sets both target ranges to the full declaration. `ServerAnalysis.analyzeScope` checks files successively and can repeat earlier files after enrichment. Core publishes a batch atomically, but `analysisForFile` can only hit `currentResult`. The parsed document cache and weak edit-projection ownership set serve different purposes.

## Goals / Non-Goals

Keep one semantic path from the authoritative program through the registry and core to presentation. Make syntax useful before semantic connection, and let warmed consumers share their resident generation. See [the proposal](proposal.md) for issue boundaries. Do not change rule decisions, expand runtime registration claims, copy server buffers, introduce a second server or depend on a legacy plugin at runtime.

## Decisions

### 1. Deliver declarative highlighting independently

Start with the [pinned upstream syntaxes](https://github.com/runem/lit-analyzer/tree/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/vscode-lit-plugin/syntaxes). Adapt the HTML, quoted-string and style injections and the CSS grammar and injection to the four supported source modes. Review selectors and included scopes transitively. The original patterns also cover names such as `raw` or styled-components constructs. Limit this slice to `html` and `css` spellings, including qualified forms, with HTML style bodies and host-language interpolations. Exclude the SVG injection. Document lexical limitations for renamed imports and same-spelling lookalikes. A semantic tokens provider would depend on activation and compete for expression ranges.

Register local scopes and embedded languages in `contributes.grammars`. Preserve both upstream LICENSE files, source revision, copyright and adaptation notes. Update the package allowlist and exact installed-file assertions together. Check scopes with pinned host grammars and actual packaged files. Verify editor rendering in an isolated installed profile with analysis unavailable, then with the selected SDK. If the editor offers no supported automated token inspection, record the Inspect Editor Tokens and Scopes observations separately from automated grammar tests. Theme colors alone are insufficient.

### 2. Carry precise source evidence from discovery

Extend `DeclarationEvidence` additively with an optional identifier range. Capture the full syntax span and the named node's identifier span from the same authoritative source, using the existing UTF-16 convention. Include decorators and modifiers in the declaration, exclude trivia and punctuation from the identifier. Keep identity independent of positions. Preserve class and public method evidence even when a method cannot be a writable property. Follow the actual declaring symbol for inheritance, re-exports, aliases and declaration-backed components. Check shifted offsets against fresh discovery, including reused records from #70.

Registry access forwards immutable evidence and effective mappings. The extension obtains the target text under the same lease with `sourceText`, checks bounds and containment and maps each span separately. Searching source for a name could select decorators, comments or duplicate members. Omit a link if the declaration or identifier cannot be verified. Keep the existing property-only API usable by consumers that need full declaration evidence.

Capture named JSDoc targets while reading TS7 tags. Keep the original tag and name spans separate from member declarations and checker evidence. Resolve by binding kind and nearest declaring class. Prefer a named code declaration for classes and fields. For events prefer named documentation and otherwise select the literal name inside a direct instance dispatch. Keep all distinct targets at equal priority in source order. Resolve a static slot value against the direct parent. Map every link under the same lease and guard after all reads. Preserve the property-only API and exclude CSS positions.

### 3. Centralize positions, candidates and target selection

Add general completion, hover and definition methods to the host-neutral template session with discriminated serializable results. Share their resolver with the existing property methods and preserve the original methods' domains and return shapes. Expose kind, source name, modifier, origin or replacement range, insertion text, type display, documentation and target evidence only where supported. No editor imports in core or Lit policy in discovery.

Use the innermost eligible template, exact source mappings, parsed element identity and the existing tolerant scanner. Extend that scanner for incomplete tag names, binding prefixes and static value boundaries. Use a single replacement span per item that covers the token being edited, including any remaining suffix, while retaining modifiers, quotes and delimiters. Reject unsafe mappings and positions inside expressions or projected names. A proven static tag can still supply member context. An editor line regex cannot distinguish comments, multiline markup, nested templates or sibling elements.

Use the registration index for tag names and enrich only the relevant receiver or direct slot parent. Resolve fields, effective aliases, documented slots and events through registry helpers. Filter assignments by element and namespace, folding HTML attribute spelling consistently with the parser. Keep property and event case and distinguish `.value` from `value`. Prefer component evidence over applicable platform defaults. Keep methods navigable at explicit references without suggesting them as writable fields. Do not infer aliases from arbitrary fields or filter by import-rule results.

#### Static attribute values

The [pinned legacy provider](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/document-analyzer/html/completion/completions-for-html-attr-values.ts#L38-L63) follows aliases and inserts stringified literal and enum values directly. Preserve applicable choices using the current checker's effective write type and the same inbound conversion evidence as ordinary attribute diagnostics. Collect distinct string, finite number and boolean literals, including aliased unions and known string and numeric enum values. Ignore nullish alternatives. Keep a spelling only if conversion recovers the intended member. Never execute a converter or infer values from a rendered type. Keep platform keywords and named slots scoped to their receivers.

For String use the literal text. For Number require the decimal spelling to round-trip through `Number`. Lit's built-in Boolean converter tests presence, so `enabled="false"` also sets the property to true. Offer only `true` when that member is allowed. A textual vocabulary such as `draggable` permits both `true` and `false`. Keep `?enabled` values under expression IntelliSense. Document this correction to legacy behavior and omissions for unproven conversions.

#### Source-safe insertion

Keep the semantic label separate from plain source insertion text for literals, keywords and slots. Encode the original value in one pass as HTML attribute text that also survives TypeScript template cooking unchanged. Use terminated character references for ampersands, quotes, angle brackets, backticks, backslashes, the dollar in `${` and line endings. For example, literal `&amp;` becomes `&amp;amp;`, `${x}` becomes `&#36;{x}` and CRLF becomes `&#13;&#10;`. Encode unquoted whitespace and equals signs as well. Reject empty unquoted values, ambiguous boundaries, NUL and malformed Unicode.

Project the encoded text through the existing exact edit safeguards, including both joins. Preserve the quote style and all surrounding raw source. Require a single-line editor range and an unchanged template and attribute structure with the original value after HTML decoding. If any step is uncertain, omit that item. Never fall back to raw insertion, snippet evaluation or a wider range. This intentionally corrects unsafe legacy insertion.

### 4. Separate display evidence from type checking

Use checker data from the captured context for read types, array element aliases, literal constituents and DOM event maps. Preserve declared alias spelling where the current declaration and checker establish it. Expand a direct alias or one array element alias only for a complete union of at most 12 distinct string literals and at most 256 rendered UTF-16 units. Guard cycles and stop traversal on unsupported members or budget exhaustion. Display no partial expansion. These are proposed internal limits for #8. Test both sides of each limit. Do not recover types by parsing a rendered signature.

Use an explicit component event with `MouseEvent` evidence for the issue's `@click` example. The pinned TS7 DOM library declares `GlobalEventHandlersEventMap["click"]` as `PointerEvent`. Preserve that more specific type for native buttons. Keep CEM documentation distinct from checker evidence and never reinterpret an event payload as a listener type. Attribute signatures follow the effective binding and platform evidence. A native `class` attribute can have string semantics without a TypeScript declaration named `class`.

Use the [legacy data source](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/data/get-built-in-html-collection.ts) for HTML names, values and documentation. Review and pin an eligible `@vscode/web-custom-data` version, data shape and redistribution notices before adding it. Provide a compact offline HTML data adapter in core, loaded for features only. Verify distribution in packed core and bundled VSIX, including data license and attribution beyond JavaScript notices. Do not fetch remote documentation or use descriptive data as a checker. A separate HTML language server would duplicate routing and conflict with Lit binding semantics.

### 5. Bound semantic reuse and batch publication

Replace the sequential loop in both scheduled and interactive paths with a single `analyzeFiles` call on the ordered eligible files. Validate file identity, cardinality, project, snapshot and final generation for every result, then perform one version-guarded project publication. Keep the full synchronization inputs separate. Advance project coverage only after a complete display. Preserve the single-file API and `current()` as the last successful result in caller order.

Resolve each selected file through the captured URI before comparing live versions. Untracked virtual models may share its path. Reject shared input uncertainty before writing any entries. Reconcile a missed model change through normal tracking and scheduling, including save deferral. Avoid retrying unchanged inputs.

Once the batch is current, isolate diagnostic conversion failures in the editor. Omit only the unusable findings, replace each file’s entries including empty sets, and keep subscriptions for invalidation. Report incomplete output separately. Keep the last fully accepted revision and coverage history until a complete display succeeds. The editor must never promote partial output to a current provider view. Core batches and the CLI retain their strict behavior.

Use a per-template-session least-recently-used map of at most 16 distinct current file results, including the last published file. This covers the measured four consumers with a fixed memory ceiling on entry count. Store immutable results, never native handles. Key by admitted canonical file within one policy, owner and current context/view. Recheck eligibility on every hit, including cancellation before and after asynchronous operations. Commit entries together only after batch validation, keeping the last positions on overflow. A hit changes recency only. Preserve weak ownership for caller-held edit projections even after eviction. A separate unbounded project cache would keep unrelated files alive.

Discard stale eligibility on generation, context, snapshot or scope changes and clear retained entries on disposal. A new accepted scope must drop closed consumers. Keep document lifetime, text, dirty state, owner and relevant dependency revision checks in the coordinator even when identifiers repeat. An unaccepted host publication cannot authorize a provider. Enrichment may advance the generation on the same lease. Validate the returned view, refresh all current consumers once and serve results only if still current. Reconcile a committed generation change even if the initiating request is cancelled. Superseded operations cannot adopt unrelated generations.

### 6. Keep verification representative

Extend the existing provider registrations and retain the final guard after every asynchronous target lookup. Use applicable triggers including `<`, `.`, `?`, `@`, whitespace, `=` and quotes, and explicit invocation. A cheap host prefilter may decline clearly unrelated requests. Core decides ambiguous positions. Render documentation as untrusted text. Compare Lit-only contributions with public commands and a TypeScript expression control. Update property signature assertions, test doubles and instrumentation that currently intercept only `analyzeFile`.

The existing `tests/performance/batch.mjs` editor control exercises the public server session. Add a production-path driver with the same one/four-consumer workloads and a separate independent resident. Open all tabs, settle, then change a shared dependency so every selected consumer has a distinct expected diagnostic. Measure from the triggering edit through the last correct Problems event, including debounce and synchronization. Also measure first readiness from opening the selection. Match file, range, version, severity, rule and expected message. Report starts, attempts, actual per-file rule passes, publications, clears and client transfers separately in an instrumented profile. Record the final generation and avoid counting API wrappers as checks. Compare identical fixtures on each revision, preserving the original sequential path for baseline runs.

## Risks / Trade-offs

- Broad injections can take over TypeScript expressions → test quoted, nested, multiline, ordinary and lookalike controls before enabling semantic features.
- TypeScript beta APIs can omit alias or identifier evidence → prove the required examples on the pinned SDK and report unsupported cases explicitly. Never fabricate a target or weaken the acceptance fixture.
- More completion triggers and retained results can increase work → measure cold and alternating queries, cache overflow, eviction and restart. Keep warm checks and logical retention deterministic. Shared heap checkpoints alone cannot establish retention.
- Late cancellation or a coalesced disk event can race a batch → retain #69–#71 race controls and check both publication and final provider return.

## Migration Plan

Deliver sequential reviewable PRs under one active change. First ship only grammar assets, attribution and verification. Next land declaration evidence, then batch/reuse, then contextual completions and finally hover, definition and integration evidence. Keep each slice buildable and preserve existing property features throughout. Roll back a failing slice with its dependent adapters and tests together, keeping independently verified earlier slices. No user-data migration is required. Close #8 only after the combined acceptance run.
