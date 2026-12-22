# Design

## Context

[Issue #4](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/4) builds on the discovery, registry and editor sessions already on main. In `strategies/lit.ts` the three configuration paths share `parseReactiveOptions` and `addReactiveProperty`. They keep only some attribute and reflection options. `strategies/index.ts` canonicalizes implementation fragments onto declarations. `discovery/metadata.ts` combines direct, inherited and documented members. The registry performs exact attribute lookup. Current editor fixtures import the component in the consumer.

## Goals / Non-Goals

**Goals**

Represent the public configuration once and expose it consistently through standalone discovery, embedded collection and lazy enrichment. Keep type evidence usable when conversion behavior is unknown.

**Non-Goals**

No converter execution, attribute-value assignability policy ([#5](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/5)), missing-import rule, template-derived API, second checker or new project graph. No dependency on a manifest or on the template changes in #3.

## Decisions

### Resolve names at the source of the evidence

Follow Lit's `ReactiveElement.createProperty` and `__attributeNameForProperty`. Share option parsing across source and compiled decorators, literal static fields and supported getters. State disables attributes. Preserve a string alias exactly, disable on `false` and use `propertyName.toLowerCase()` for an omitted or enabled attribute. Keep the property name and reflection separate. A general case-insensitive lookup in core would hide bad records and alter vanilla and explicit names.

Emit exactly one reactive mapping per enabled property. For `readOnly`, an explicit `attribute: 'readonly'` produces the same spelling as the default but retains explicit option provenance. Disabled and state properties suppress inherited reactive mappings.

### Bound uncertainty by the write target

Process each object in write order. Distinguish an omitted option in a known configuration from an unknown configuration. Record the responsible expression and report incomplete attribute coverage if its uncertainty still affects the result.

- A named declaration such as `@property(options)` with unresolved options replaces the inherited configuration for that member. Inside a member's options, an unknown spread or computed key affects only options it could overwrite. An unknown converter alone leaves a proven attribute intact. A later `attribute` write recovers that option, but an enabled alias still needs evidence that state does not disable it.
- In the outer `properties` map, an unknown key or spread affects every earlier local or inherited entry it could replace. An unconstrained key can target any string member. A later literal member entry replaces the entire configuration for that key, including normal defaults for omitted options. Other uncertain members stay uncertain.
- For a supported `...super.properties`, apply the known superclass map at the spread position. A later local entry wins over the spread and a later spread can overwrite an earlier local entry. Only actual keys in that map are copied. The inherited reactive metadata may also contain decorator-only properties. Preserve any genuine uncertainty about the superclass map.

### Keep configuration separate from member types

Use an optional array of neutral member option evidence on `WebComponentRecord`, re-exported by core. Each fact carries strategy, original member name, option key, source file and UTF-16 range, a value form and a bounded description where available. Represent identifiers or qualified references by name, inline functions by form, object methods by known keys and opaque expressions by an unresolved form. Preserve both `type` and `converter`, including shorthand. Keep omitted options distinguishable from unresolved ones. Include the configuration origin even for implicit or disabled mappings. The option names are data provided by the strategy. Dedicated Lit fields in CEM or `MemberSemantics` would violate the shared contracts.

A reference spelled `String` is syntactic evidence. Do not promise built-in identity by spelling, inspect function bodies, retain arbitrary source text or issue new checker calls per option. Leave conversion interpretation to future rules. Continue using the same snapshot's read and write references for assignability.

### Merge once per effective member

Carry facts through fragment combination and canonical declaration pairing. Use checker-derived declaration and base relationships. Inherit a resolved mapping only if no nearer write can replace it. A nearer unresolved declaration blocks fallback. For example, an unresolved override of `readOnly` hides both `base-read-only` and the possible default `readonly`. Keep the subclass issue, property and checker references. Leave the base record intact.

Build the field and mapped attribute from the same decision, retaining the supplying file and range. Appending every base attribute would keep obsolete names alive. Do not manufacture semantic members from JS implementation details or infer reactivity solely from a declaration. Keep documentation and other independent evidence distinguishable.

Collect details at full collection or enrichment. Preserve the cheap registration index, snapshot isolation and invalidation on option-only edits including changes to supplemental JS. Verify the JS-only and dual-package paths separately. Use an isolated Material Web text-field consumer to exercise real compiled decorators without changing the existing performance fixture.

### Prove the editor boundary

Use the existing native-preview provider fixture with a configured, initially unopened registration root and a consumer importing only Lit. Verify completion and hover with the actual commands. Remove and restore registration through unsaved edits, wait for current analysis before negative assertions and exclude unrelated providers from attribution. This exercises the project-wide index and catches any future import-only shortcut in #54.

## Intentional differences from legacy discovery

- **External declarations.** The legacy [analysis context](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/default-lit-analyzer-context.ts#L263-L268) enables a [fallback for declaration properties](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/analyze/parse/convert-component-definitions-to-html-collection.ts#L53-L61) in external libraries. It can expose `readOnly` as an attribute when no mapping exists. A declaration alone proves the property shape only. Require independent attribute evidence, such as a matching implementation's reactive configuration, before exposing a mapping.
- **Referenced options.** The [legacy fixture](../../../tests/fixtures/legacy/pnpm-lock.yaml) pins `web-component-analyzer@2.0.0`. Its `resolveNodeValue` can follow some references, including `const options = {attribute: 'aka'}` used in `@property(options)`. This change supports literal configuration without general reference evaluation. For unsupported references or dynamic expressions that leave the mapping unknown, retain a located issue and incomplete attribute coverage. Guessing an alias or executing project code would make the result unreliable. A named converter inside a known literal can still be recorded as syntactic evidence.

## Risks / Trade-offs

- Ambiguous options → carry explicit uncertainty and keep known checker types usable.
- Conflicting metadata → assert effective mappings, per-member origins and absence of obsolete aliases in both collection modes.
- Evidence overhead → measure eager, lazy and large-project paths before and after on the unchanged fixtures.

## Migration Plan

Document the corrected default spelling and additive evidence. Existing property lookups keep their spelling. Consumers can upgrade discovery and core together and roll back together. The registry has no persistent data to migrate.
