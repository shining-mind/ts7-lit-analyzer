## Context

The template scanner and mapped markup position in analyzer-core establish context. The VS Code provider owns triggering, request cancellation and editor lifetime.

## Goals / Non-Goals

Support bare and partial opening names, including nested elements, with the usual native and registry candidates. No automatic closing tag insertion, new vocabulary or relaxation of semantic freshness.

## Decisions

Recognize the position immediately after the opening delimiter before whitespace without treating arbitrary later whitespace as part of a name. Keep raw text, style bodies, template substitutions, comments and uncertain mappings suppressed. Reuse normal exact replacement mapping.

Prefer the editor's filtering of successful current results. When typing overtakes an automatic request, allow a narrowly scoped fresh request for the active opening prefix. Require a current version and semantic confirmation before showing suggestions. Keep retries bounded to the typing interaction. Respect cancellation, cursor movement, document switches, editor settings and disposal. Do not register every letter as a general trigger or send a stale item to the editor.

## Verification

Exercise a delayed request, typed prefixes, accepted native and custom tags and unaffected binding completions. Compare against 5bf58a2 using template, parser and editor typing measurements.
