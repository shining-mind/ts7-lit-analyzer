# Proposal

## Why

The registry and editor-host foundations are implemented, but the analyzer still cannot inspect Lit templates or produce binding results. Issue #23 is the next critical-path step toward the first end-to-end POC: focused binding diagnostics and host-neutral completion, hover, and definition data backed by the same TypeScript 7 snapshot.

## What Changes

- Add host-safe tagged-template extraction to the TypeScript 7 session, including raw and cooked static segments, expression ranges, and checker-resolved tag identity through aliases, namespace accesses, and re-exports.
- Add Lit virtual HTML documents with collision-resistant expression markers, a segmented bidirectional UTF-16 source map, and parse5-backed element and expression-only binding records in `analyzer-core`.
- Implement local property and boolean-binding checks with `no-incompatible-type-binding`, event-listener callability with `no-noncallable-event-binding`, and host-neutral property completion, hover, and definition DTOs. These checks do not introduce a general rule system.
- Recognize static Lit HTML tags without expanding `literal` or `unsafeStatic`; templates whose markup may depend on static values produce explicit incomplete analysis for affected regions.
- Compose template analysis with eager and lazy registry sessions, explicit lazy enrichment, cancellation, unsaved overlays, and project references without introducing another TypeScript parser or type checker.
- Analyze templates only in host-selected open project source files. Closed project and dependency sources still contribute discovery and member semantics, but dependency render templates are never analysis inputs, including when opened or explicitly requested.
- Preserve standalone discovery of explicitly supplied package entrypoints in both eager and lazy modes. Apply project-source restrictions at the template boundary.
- Define ordering for overlapping lazy scope changes and overlays. Use the discovery commit as the cancellation boundary for scope changes, overlay updates, and removals in both discovery and registry sessions.
- Add focused mapping, parser, semantic, and integration coverage, including the existing legacy `counter-element` scenario and an unsaved property-type update.
- Harden the vertical slice against accessor write-type mismatches, stale feature results and semantic handles, unsupported Lit values, dependent static markup, incomplete member types, and superlinear template-document construction.
- Bound repeated expression-handle storage, validate source membership through the TypeScript program, and share one lexical HTML state machine across marker preparation, fallback recovery, and positional features.
- Document the supported vertical-slice boundary and update parity status without claiming general template or rule parity.

The change deliberately does not add CLI or VS Code providers, a delivery transport, a configurable rule registry, ordinary attribute-binding analysis, mixed-value rules, directives, static-literal expansion, CSS analysis, formatting, or code actions. Ordinary attributes require a separate converter-aware design: default conversion must be explicit, and custom converters must not be approximated using the declared property type. This change does not rely on Lit's internal `private-ssr-support.js` contract.

## Capabilities

### New Capabilities

- `lit-template-analysis`: Host-independent Lit tagged-template identity, virtual documents and source mapping, focused expression-only binding diagnostics, and host-neutral property feature results over one project and snapshot.

### Modified Capabilities

- [ts7-component-discovery](./specs/ts7-component-discovery/spec.md) — preserve explicit standalone package roots, define lazy scope and overlay ordering, and distinguish cancellation before and after a mutation commits.
- [component-registry](./specs/component-registry/spec.md) — keep mutation results and the current view consistent with discovery when a signal arrives after commit.

## Impact

- `packages/cem-analyzer-ts7` owns tagged-template extraction, discovery scope, overlay ordering, and the final cancellation check before each scope or overlay commit.
- `packages/analyzer-core` owns virtual documents, Lit template analysis, property features, and registry publication of committed discovery results. Parsing uses a pinned parse5 dependency.
- `tests/fixtures/legacy`, `tests/fixtures/webcomponents`, and package/root integration tests: focused property-binding, source-mapping, eager/lazy, overlay, and project-reference evidence.
- `docs/parity.md`, package guides, and the TypeScript 7 research record: verified scope, limitations, and any measured extraction/request costs.
- Issues: implements #23 and contributes to parent #2; CLI and editor exposure remain #24 and #25.
