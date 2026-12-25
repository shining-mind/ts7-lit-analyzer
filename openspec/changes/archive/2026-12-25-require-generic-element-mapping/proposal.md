# Proposal

## Why

[Issue #107](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/107) requires a verified instance for generic property bindings. When the global mapping is absent, repeated coverage issues give the user no fix at the registration.

## What Changes

- **BREAKING** Report a missing global tag entry for a generic class at the registration as an error in both profiles. Explain how the entry supplies type arguments.
- **BREAKING** Mark property writes on an unverified generic receiver incomplete, including concrete members. Keep ordinary classes and concrete subclasses independent of this requirement.
- Check instantiated fields for exposed checker errors, including nested errors. Reserve checks for unbound parameters for setter types.

## Capabilities

### Modified Capabilities

- `lit-binding-rules` adds a generic registration rule, specifies precedence and updates field examples.
- `lit-template-analysis` requires a verified generic receiver for property writes.
- `parity-reporting` distinguishes the new TS7 rule from the 23 legacy rules.

## Impact

Shared core policy affects the CLI and editor. Discovery still exposes declaration-based reads and independent setters. No new dependencies or project settings beyond the rule ID.
