# Design

## Context

At `5e0a4b2`, `@ts7-lit-analyzer/analyzer-core/project-settings` exports a runtime function and a declaration for `ruleLevel(id: string, input: unknown, cli?: boolean): RuleLevel`. It unwraps one single-element array before applying optional CLI conversions. The only repository caller passing a third argument is the Commander option parser. The same CLI later validates the saved profile and applies explicit levels. The server uses `ruleProfile` on its verified configuration and supplies defaults with a redacted reason on failure. The extension logs the reason once until it changes or the profile recovers. No accepted requirement promises the optional host switch. External callers cannot be ruled out.

## Goals / Non-Goals

Preserve saved settings, CLI behavior, editor fallback, profile repair and diagnostic parity. Keep level policy and project validation in core. Do not remove aliases, change session policy, add dependencies or move settings into the extension. No discovery, registry, template analysis, editor lifecycle or provider changes are needed.

## Decisions

- Map five literal tokens to their corresponding primitive inputs in the parser for each CLI rule option. Pass other strings unchanged. Reject general number coercion, JSON parsing and case or whitespace normalization because they expand valid input. Keep Commander validation per occurrence, last assignment wins and project validation before merging explicit overrides.
- Remove the third parameter in the pre-alpha API. A deprecated adapter accepting CLI spellings in core would keep the boundary violation. Importing the CLI there would invert the package dependency. Keep the existing subpath, other exports, two-argument semantics and errors.
- Exercise the old signature through an offline installed package before changing it. Then test the migrated client at runtime and compile against installed declarations. An unexpected third argument in JavaScript has no effect on validation. Verify that neither CLI nor editor has to reimplement project validation.
- Extend the public Playground rule project checks on disposable copies. Use the same inherited settings for the CLI and the real host, covering `no-unknown-event` with typed scalars and arrays. Include other configured findings to detect partial fallback. Check one redacted warning, a working provider, live repair, recurrence and independent project stability. Preserve existing configuration lookup checks.

## Migration plan

Before upgrading, clients passing `false` or `undefined` as the third argument can omit it. Clients passing `true` must convert the five exact argument strings to the corresponding primitives before the two-argument call. For an old single-element array of CLI text, convert its element once. Do not coerce saved project strings or unwrap nested arrays. This works on both revisions. Document these cases and the packed evidence for #10 before modifying the validator.

## Risks / Trade-offs

- A source edit is necessary for typed three-argument clients. Plain JavaScript clients relying on the switch will receive validation errors for unconverted strings. Verify these cases explicitly and mark the commit as breaking.
- Parsing project data through the new command-line helper would silently accept bad input. Exercise malformed settings even under an explicit override and compare the two hosts' intentionally different failure paths.
- Avoid new configuration reads and semantic work. Compare affected scenarios in paired runs and check the existing editor counters.
