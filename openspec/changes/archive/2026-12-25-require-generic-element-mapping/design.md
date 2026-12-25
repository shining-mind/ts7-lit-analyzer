# Design

## Context

A generic declaration alone does not establish a tag's type arguments. Users can supply them with a global tag map entry even when a class relies on defaults.

## Goals / Non-Goals

Provide one source-local fix and let TS7 select the field. Keep registration diagnostics separate from coverage. Discovery still exposes setter evidence to independent consumers.

## Decisions

- Share eligibility with the opt-in rule. The new rule owns missing entries on generic registrations. Existing entries keep the general rule's compatibility checks. A module-local map cannot register a tag.
- Require the same unambiguous receiver for all property bindings on a generic owner. Preserve declaration lookups, attribute semantics, ordinary components and concrete subclasses. A mapped field needs only an error check. Setter parameters also need the existing bound-symbol checks because the public API exposes their declaration types.
- Keep the existing traversal surface fixed. Do not follow new edges or evaluate syntax to undo checker reductions. Before extending the supported cases, collect a concrete failure from actual use and review the contract separately.

## Risks / Trade-offs

Unmapped generic components lose independent property verdicts until their registration is fixed. The new default error can change the CLI status. Rule overrides affect only the registration diagnostic.

## Migration Plan

Add a global entry for each registered generic tag with explicit or defaulted arguments. Use the rule override to adjust severity during migration.
