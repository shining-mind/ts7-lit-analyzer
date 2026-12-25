# Proposal

## Why

[Issue #107](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/107) reproduces four property errors for a list whose registered instance uses the default `string` argument. Direct TypeScript assignments reject only the two number cases. The registry describes the class declaration, so the binding checker currently sees `T[]` and `() => T[]` even when the project fixes the argument for this tag.

## What Changes

- Collect generic class and registration evidence for exported and local owners. Keep member references tied to the declaration.
- Resolve property writes against the verified global tag instance using the current TS7 checker. Preserve independent fields and setter restrictions when a substitution is unavailable.
- Check the original issue against direct assignments, including a change to the default and its reversal in the CLI and editor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` records generic class evidence and verifies ownership of registered local classes and retains public setter parameters independent of the receiver.
- `lit-template-analysis` selects the instantiated field for a property binding.
- `lit-binding-rules` checks the effective type on the original binding name and recognizes registrations of the same generic declaration.

## Impact

The component record gains an optional marker. Eager discovery includes registered local TypeScript classes without giving them export provenance. The embedded entry point adds a write availability predicate for checker types. There are no new standalone queries, settings, dependencies or changes to serialized member types. Both hosts use the same core result.
