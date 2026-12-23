# Design

## Context

The core already resolves Lit declarations, uses parse5 for markup and consults a per-analysis cache of HTML targets. The scanner folds names, and parse5 adjusts foreign names while reporting attribute locations under tokenizer keys.

## Goals / Non-Goals

Keep one parser, checker and source map per existing operation. Validate the SVG subtree and retain HTML behavior. Exclude XML file support, rendering, geometry validation and new configuration.

## Decisions

- Select SVG from canonical declaration evidence after explicit language overrides. Supply an SVG fragment context to parse5 so offsets stay unchanged. Carry namespace evidence on elements and bindings. Resolve unfinished names using the nearest open parent.
- Separate target caches by namespace. Query the global SVG element and event maps on demand and share a curated case-sensitive attribute vocabulary between rules and providers. Avoid deriving attributes from arbitrary writable properties.
- Keep the editor's HTML grammar for inline SVG. Use its XML grammar for tagged fragments because the HTML grammar marks standalone SVG children as invalid. Reuse the host interpolation grammar and verify scopes in a clean installed profile. Lexical matching cannot resolve aliases or disambiguate lookalikes.

## Risks / Trade-offs

Parser recovery and HTML integration points can change ownership. Exercise collisions and incomplete input. DOM availability depends on the project. Offer links only for verified declaration spans. Compare the same strict Material subset and measure ordinary and SVG edits separately.
