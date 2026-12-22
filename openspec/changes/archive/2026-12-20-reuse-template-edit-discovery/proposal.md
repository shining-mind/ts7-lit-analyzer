## Why

Typing a tag or event inside a render method can repeat a project registration scan and JS metadata recovery on every character. An unchanged global tag map currently defeats local invalidation.

[Issue #89](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/89)

## What Changes

Prove a narrow static text edit on both canonical ASTs, carry forward verified metadata and adjust registration evidence without touching earlier readers. Add a realistic Extension Host benchmark with independent counters.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery`
- `package-testing`

## Impact

The supplied-program path in cem-analyzer-ts7 owns discovery reuse. The checker, template analysis, editor freshness checks and CLI program remain authoritative.
