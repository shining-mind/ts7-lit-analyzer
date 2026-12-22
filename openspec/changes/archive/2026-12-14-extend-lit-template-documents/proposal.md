# Proposal

## Why

[Issue #3](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/3) needs stable HTML and CSS source coordinates while a user edits a Lit file. The current HTML-only core suppresses all semantic results for possible static substitutions, including some unambiguous element names, and its position mappings cannot establish whether an edit is safe.

## What Changes

- Allow optional exact HTML and CSS tag names in the core. Explicit choices take precedence over automatic Lit discovery. Unconfigured lookalikes stay excluded.
- Provide immutable CSS documents for canonical Lit CSS, configured tags and supported HTML `<style>` bodies, preserving expression identity and bidirectional UTF-16 mappings.
- Resolve a restricted set of canonical Lit `literal` element names in `staticHtml`. Preserve uncertainty when proof is missing.
- Project safe virtual changes back to source as an atomic set of edits. Protect expressions, nested documents, escapes, delimiters and stale ranges.
- Verify incomplete input, recovery and existing property features in a real editor host.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-template-analysis` — extend identity, CSS extraction, static element resolution, mapping and edit safety while retaining the current checker and HTML API.
- `vscode-lit-analysis` — require safe recovery of existing diagnostics and property features during incomplete template edits.

## Impact

The core consumes existing neutral TS7 records and the captured program. [#4](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/4) shipped in [#56](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/pull/56). Once the core proves a static element name, it uses the same registry metadata and binding checks as for a tag written directly in HTML, including original property names and effective attribute aliases.

Discovery, registry, CLI options and editor settings retain their existing responsibilities. No new parser dependency is planned. Public configuration delivery belongs to [#7](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/7) and the editor work. CSS services and colors belong to [#9](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/9). Formatting and code action providers belong to [#10](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/10).
