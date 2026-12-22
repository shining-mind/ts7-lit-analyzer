## Why

Some libraries publish only declarations and bundled JavaScript. An OXC-style class initializer stores the named class in a temporary variable, initializes statics and returns that temporary. The emitted decorators import a local helper. Skipping either identity can hide all inherited Boolean bindings even with a public TypeScript field.

Follow-up to [issue #87](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/87)

## What Changes

Support the verified assignment sequence and local decorator helper in bounded dependency recovery. Preserve the consumer checker, manifest precedence, negative evidence and existing unsupported cases.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`
- `package-testing`

## Impact

TS7 discovery matches the exported class using framework-independent JavaScript syntax. Only the Lit strategy recognizes decorator helpers and evaluates Lit metadata. Application projects, registry ownership, CLI and editor presentation stay unchanged.
