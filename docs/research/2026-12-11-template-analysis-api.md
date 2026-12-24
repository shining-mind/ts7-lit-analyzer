# TypeScript 7 template-analysis API evidence

**Date:** 2026-12-11
**Status:** Verified on `typescript@7.1.0-beta` for the scenarios below. The API remains unstable; this is not a claim of complete Lit analysis or stable TS7 API behavior.

## Scope

This note records TS7-specific observations for template analysis. Observable analyzer requirements and scenario coverage belong to the [OpenSpec verification record](../../openspec/changes/archive/2026-12-13-add-lit-template-property-analysis/verification.md). Component delivery through CLI and VS Code remains follow-up #24/#25.

## Tagged templates and declaration identity

`packages/cem-analyzer-ts7/test/tagged-template-probe.test.ts` verifies ordered array overloads of `checker.getSymbolAtLocation` and `checker.getTypeAtLocation`, repeated `getImmediateAliasedSymbol` across renamed re-exports, and explicit unresolved-alias detection with `isUnknownSymbol`. An unknown alias can still expose a local declaration, so declaration presence alone is not proof of resolution. Direct, renamed, namespace, and re-exported Lit tags resolve to their canonical declaration files, while ordinary and static `html` declarations remain distinct.

One AST limitation matters for extraction: `rawText` was absent on a no-substitution template literal even though its declaration marks the property as required; interpolated heads and tails exposed it in the tested escape case. Raw source must therefore also be recoverable from exact literal delimiters and source ranges. Cooked `text` preserved the tested ordinary content and converted raw `\\n` to a newline. The probe does not claim complete invalid-escape recovery; unavailable cooked values remain an explicit analysis-incomplete case for the implementation.

## Expression and binding types

The probe verifies `StaticValue` classification from real expression types, boolean/union inspection through `TypeFlags` and `Type.getTypes()`, and event callability through `Type.getCallSignatures()` plus a resolved `handleEvent` member type. It does not establish event payload checking or static-literal evaluation.

Session regressions additionally verify `Type.getConstraint()`, `Type.isTypeParameter()`, `Type.isIntersectionType()`, and `checker.getBaseConstraintOfType()` on the pinned beta. Static-value classification covers canonical aliases, constrained parameters, symbol-less conditional base constraints, heritage, unions, and intersections, with unconstrained parameters treated conservatively as uncertain. Boolean tests cover constrained parameters, `boolean & {}`, an incomplete unconstrained source, and an incompatible unconstrained target under the strict target policy. Exact-range type queries accept project-relative paths through the same canonicalization as extraction.

The public async checker exposes no dedicated write-type or instance-aware substitution query. For non-generic asymmetric accessors, `getTypeOfSymbolAtLocation` supplies the read type, so property assignment resolves the canonical setter declaration and calls `getTypeAtLocation` on its parameter. Eager/lazy integration verifies both directions against direct TypeScript assignment behavior; ordinary writable fields retain the collected member type and hover retains the read type. Generic accessor targets and getter-only/`readonly` members are explicitly unavailable rather than approximated.

TS7 `getTypeAtPosition` uses token-level navigation rather than complete-expression lookup: a call start can produce the function type, and a property-access start can produce the receiver type. `getTypeAtLocation` on the exact expression node returns the complete-expression type. The analyzer therefore uses deepest-node or exact-range lookup instead of relying on positional convenience semantics. See [microsoft/TypeScript#65932](https://github.com/microsoft/TypeScript/issues/65932).

## Strategy boundary

Binding policies live in `LitFrameworkStrategy.templateSemantics`, reached through `getTemplateBindingSemantics(framework)`. The generic collector only resolves types, while the public session contract remains framework-dispatched and snapshot-safe. Separating the remaining generic snapshot-checker responsibility from component collection is #39.

## Behavioral boundary

`tests/template-analysis-integration.test.ts` covers canonical ordinary/static Lit tags, expression-only property diagnostics, legacy-strict boolean checks, event callability/`handleEvent`, and host-neutral property feature DTOs over eager/lazy snapshots and referenced-source overlays. Static literals are not expanded, ordinary attributes await explicit converter semantics, and event payload checking is excluded. These are local checks rather than a configurable rule system. Lit runtime accepts truthy/falsy boolean-attribute values, while the implemented source-type policy intentionally follows the stricter legacy analyzer.
