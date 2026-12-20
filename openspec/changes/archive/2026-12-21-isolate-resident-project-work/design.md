## Context

The editor scheduler owns work ordering. The registry owns LRU decisions. Core tracks pending requests per connection and each supplied context serializes its own mutations. The public client supports outstanding promises across project snapshots. This does not guarantee simultaneous execution on the native server or native cancellation.

## Decisions

Admit up to two distinct runtime owners on the server path. Keep a single ordered stream per owner, including feature enrichment, and retain a cancelled operation until it settles. A busy owner must not block other ready owners. Preserve order at exclusive disposal and eviction boundaries. Decide residency pressure when work starts, including admission retries, before another session can be created. Leave legacy self-managed scheduling serial. Keep document association, read leases, cancellation signals and acceptance checks authoritative.

## Risks and verification

Overlapping mutations of a registry or reusing an evicted slot early would expose stale results or exceed capacity. Verify FIFO order per owner, the global bound, blocked eviction, failures, disconnect, replacement and teardown. Compare B feature and analysis responses under a controlled delay in A separately from ordinary editor profiles. Monitor live sessions, completion latency and provider results.

The native probe submits independent requests through one live SDK connection and checks A again after disposing a separate B snapshot. Keep the serialized path for owners without this server connection and for capacity changes and disposal. A client failure follows existing error and reconnect handling, with no replay of stale results. The delayed hover experiment measures scheduler progress after a response and does not establish native request cancellation or parallel execution in the server.

Capacity is per coordinator and includes in-flight creation and retiring owners. A new connection has an independent scheduler and is not delayed by retirement of a disconnected epoch. Closing the dead client may be necessary to release pending RPCs.
