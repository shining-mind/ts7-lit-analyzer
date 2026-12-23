# Proposal

## Why

Strict analysis of 219 Material Web files produces 27 false unknown-element warnings for inline SVG. [Issue #94](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/94) also calls for usable editor support when an icon is split across Lit templates.

## What Changes

- Recognize Lit SVG fragments and follow the parser's SVG and HTML namespaces.
- Check names and bindings with the project's SVG types and SVG attribute vocabulary.
- Offer contextual completions, hover and navigation, and highlight SVG in the packaged extension.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lit-template-analysis` covers template identity, namespace tracking and host-independent editing results.
- `lit-binding-rules` checks SVG targets in both hosts.
- `vscode-lit-analysis` covers installed highlighting and provider behavior.

## Impact

The core extends markup records and lookup. The CLI and editor consume the same results. The extension adds lexical grammar coverage. Discovery, rule profiles and project configuration remain unchanged. Standalone XML files and full SVG value validation are outside this change.
