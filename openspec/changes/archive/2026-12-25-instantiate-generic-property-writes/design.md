# Design

## Context

The registry's write reference belongs to a class declaration. Two tags may name different instantiations of that class. A read or a declaration query cannot choose one of those tags on behalf of a binding.

## Goals / Non-Goals

Match direct TS7 assignments for the verified component in [#107](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/107). Keep registration checks, attributes, hover and write access separate. Contextual typing, inference from a binding value and reconstructing the origin of a checker type are out of scope.

## Decisions

1. Discovery marks classes with type parameters. Retain registered local classes in eager discovery so the non-exported example has a verifiable owner in both modes. Resolve global tag map identity through the checker. A lookalike module-local map cannot register a competing class.
2. Keep the receiver local to a tag and analysis pass. Check the global entry against the collected class by checker identity. Conflicting entries cannot select an instantiation. The registration rule can recognize the same declaration independently of assignability between its open and specialized types.
3. Preserve the registry's write decision. For writable fields use the instantiated member's non-missing type to respect exact optional properties. Use the setter parameter for explicit accessors. Replace the blanket exclusion of generic owners with a check of the actual parameter type. A setter still requiring substitution remains unavailable. A concrete subclass already has its base arguments applied by TS7.
4. Use the resulting checker type as the authority. Detect exposed error types and unbound component parameters on the selected write. When no instance can be selected, only use independently concrete declaration writes. Never walk declarations, constructor chains or expressions to reverse type reduction. Never manufacture a type or infer an argument by reading display text. A diagnostic in a type declaration is for TypeScript to report. Discovery and core share a write availability predicate through the embedded entry point. Its inputs are checker types from the active lease. It only inspects the final type, never the history of the substitution.

## Risks / Trade-offs

- A reduced type can hide an earlier TypeScript error. Accept the checker result for the binding when it provides a usable target. Unavailable write targets still produce incomplete coverage.
- The public checker cannot always specialize a setter parameter. A getter is insufficient evidence. Keep these cases incomplete.
- Cache instance lookup per tag in the current pass. Avoid receiver work for ordinary components. Compare updates to fresh results and keep checker handles within one snapshot.

## Migration Plan

No consumer migration is required. Reverting the change restores declaration-only lookup.
