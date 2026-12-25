# Design

## Context

In one TypeScript 7.1.0-beta snapshot, `checker.resolveName('Function', SymbolFlags.Type)` and `getDeclaredTypeOfSymbol` supplied the same type identity as a global annotation, its alias, `globalThis.Function` and an explicitly typed `handleEvent` member. That interface had zero call signatures. A module-local interface named `Function` also had zero signatures but a different identity.

## Goals / Non-Goals

Accept the broad callback type in both positions where Lit invokes a function. Preserve explicit signatures, the existing union policy, Lit removal and skip values, and the difference between proven errors and unavailable evidence. Exclude event parameter and payload checking, structural lookalikes, arbitrary subtypes and general changes to property assignability.

## Decisions

- Keep the rule's reporting, suppression and event-name range intact. Refine the core listener compatibility helper used by value inspection. Leave the existing handling for `any`, `never`, nullish listeners, missing evidence and union branches in place.
- Use one callability check for direct listeners and method types after their respective guards. Check signatures first. For a signatureless class or interface compare the real TS7 type identity to the declared global `Function` type using the existing per-analysis `Targets.global` lookup. The file's targets supply the checker and cache the lookup within the snapshot. No lookup is needed for ordinary functions, primitives or anonymous object literals.
- An absent global supplies no positive evidence. Continue ordinary member checks. A member must itself be callable under the existing policy, since Lit calls it directly. Nested listener objects and nullish methods do not satisfy that check.
- Never decide by printed text, a local declaration name, shape or assignability to a broad interface. These can admit unrelated objects. A type alias preserves identity even when its spelling differs.

## Risks / Trade-offs

- Looking up a global for every binding could add checker traffic. Keep access lazy and scoped. Check affected paired workloads and work counters against the pre-change revision.
- A stale result could survive an edit with unchanged template text. Exercise the transition to a number and back in the real host, keeping a second numeric control. Compare both CLI profiles with the pinned fixture and record the precise scope of the comparison.
