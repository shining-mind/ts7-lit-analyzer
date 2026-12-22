## Why

Cancelled native work may still hold its lease. The global queue blocks otherwise current requests and due analyses for independent resident projects.

[Issue #73](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/73)

## What Changes

Serialize analysis and feature work per registry and bound overlap on the shared connection. Preserve cancellation, ownership, teardown and session capacity. Exercise an intentionally paused real hover.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `editor-host-orchestration`
- `package-testing`

## Impact

The editor scheduler owns work ordering. The registry owns LRU decisions. Core tracks pending requests per connection and each supplied context serializes its own mutations. The public client supports outstanding promises across project snapshots. This does not guarantee simultaneous execution on the native server or native cancellation.
