# Incremental editor project updates

## Why

[Issue #89](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/89) exposed project-wide work during template editing. Even after the template fix, an ordinary method edit next to an unchanged global tag map still visits every program input and resolved import, and the Output channel does not explain that cost.

## What Changes

- Track observed file changes independently of their syntax, diagnostic validity and eligibility for early suggestions. Carry evidence through coalescing, cancellation, unchanged saves and both trigger policies.
- Validate canonical inputs, reuse stable graphs and update discovery by file and affected owner. Treat edits to imports, declarations, registrations, ambient inputs and malformed code as changes to specific inputs. Retain broader verification for loss of observation and genuinely broad changes.
- Limit template work to affected consumers where independence is proven. Serve available binding names on a verified current receiver even if another receiver needs semantic work. Suppress unnecessary provider work outside template regions without losing newly typed or nested templates.
- Separate directory events for known package lookup locations from compiler root and source changes. Keep conservative handling when the project's search area is uncertain.
- Restore active and unsaved editors without eagerly materializing dormant tabs. Let a first eligible request join the pending startup work.
- Correlate debug summaries for file events, project work, hover, completions and navigation. Explain actual work, wait and fallback without exposing source text.
- Test structural work separately from responsiveness, including sustained editing in ordinary TypeScript, duplicate events, multiple tabs, cold equivalence and installed behavior. Supply a manual editor checklist and an offline project generator with compiled packages, real declaration maps, inheritance, JavaScript and Custom Elements Manifests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration` — observed revisions, affected consumers, current provider requests and correlated debug summaries.
- `lit-template-analysis` — determine local configuration demand from strategy syntax and allow an available binding to use its verified receiver before unrelated enrichment starts.
- `component-registry` — separate committed input evidence from reuse of display and checker results.
- `ts7-component-discovery` — update affected graph, registration, provenance and semantic facts from observed deltas.
- `package-testing` — warm-project work limits, timing and acceptance trace checks.

## Impact

The editor, server connection, embedded lazy discovery, diagnostics and local performance fixtures change together. Keep the public analyzer and CLI contracts, current-checker semantics, canonical project authority, atomic publication and existing cold and warm editor controls. No extra service, compiler or runtime dependency is needed.
