## Context

The core extracts CSS text and UTF-16 mappings. The registry publishes CEM metadata and source evidence on a leased view. The pinned legacy analyzer (a518bf7c84ac338a7e8ab3db9dad006c06144426) used Microsoft's CSS service for completion and its SCSS service for hover and validation. It suppressed diagnostics by line number and used a separate hex-color regex in the editor. Its TypeScript plug-in had no standalone stylesheet metadata provider.

## Goals / Non-Goals

Use one stylesheet service adapter for mapped template features. Give separate CSS/SCSS editor documents component-aware part completion and checks alongside the standard VS Code providers. Formatting, folding, Sass compilation and cross-stylesheet symbol resolution are outside this change.

## Decisions

- Pin `vscode-css-languageservice` for its parsers, standard vocabulary, validation and color presentation API. Initialize services on first use and cache only syntax derived from immutable documents.
- Adapt opaque placeholders without losing source offsets. Admit original static spans for findings and exact writable spans for edits. Never evaluate an expression or apply an edit across it. Keep independent findings when the substitution does not affect their containing syntax.
- Normalize tag lists and rule levels from the same project profile. Treat changes to either as a profile change; pick the parser and cache key from the accepted configuration. CSS is the default for canonical Lit and closed HTML style bodies. SCSS is explicit for tagged templates.
- Derive CSS receiver IDs before the common rule pass to enrich only relevant lazy components. Use the current registry view for completion, hover and navigation. Leave the registration index unchanged. For custom properties use local declarations and metadata already present after ordinary receiver enrichment. A saved `custom-elements.json` contributes variable completions without starting a TypeScript project. Read it within the owning project boundary and treat it as documentation, independent of `::part` verification. Rank candidates documented by the direct receiver first, then include other available names because variables can cascade. Use real local CSS declarations for `var()` definitions when available; otherwise require unique source-backed metadata, preferring the direct receiver. Report an undocumented part only for an unambiguous explicit receiver and finished static argument with collected nonempty metadata.
- Route embedded providers through the existing Native Preview owner. Standalone providers keep stylesheet tab, document version and metadata identity separate. After detecting a static custom-element receiver, find the nearest ancestor tsconfig within the containing workspace folder. Load or retain that existing configured project with the Native Preview API `openProjects` on the same connection. No stylesheet is submitted to the TS program. Adopt an index-only registry scope and use the existing project-wide registration index to enrich only the receiver IDs referenced in stylesheets. Share the lease among eligible tabs using that configuration, release it with `closeProjects` when the last demand goes away, and retain Native Preview default-project routing for TS/JS. The cold path was exercised with SDK `7.1.0-beta` in an isolated Extension Host without a TS/JS editor.
- Keep standalone part findings distinguishable from ordinary CSS lint. Native configuration can mute or change their severity through `no-invalid-css`. Ignore duplicate conflicting receivers. For SCSS, support direct selectors even in nested rules; computed selectors and unresolved `&` ownership are outside the verified contract.

### Interaction with manifest preload (#83)

The verified project profile selects the template language for both initial markup and accepted queries. The provisional provider is restricted to eligible HTML names. Stylesheet queries wait for the accepted view. On that view, CSS suggestions can use documentation from the same package and class through the existing presentation entry and freshness guard. Discovery remains authoritative for part checks, declaration targets and lazy enrichment. A standalone variable lookup can read a saved manifest without loading a TS project or adding evidence to any registry.

## Risks / Trade-offs

Interpolation can change CSS grammar at runtime. Suppress dependent findings conservatively when the placeholder prevents a reliable verdict. CSS metadata can be incomplete even for a discovered component. Documentation mismatch diagnostics do not claim that a runtime part is missing. If the stylesheet has no available configured project, ordinary stylesheet features still come from VS Code.
