# Proposal

## Why

[Issue #70](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/70) tracks a gap between lazy discovery and the Native Preview integration. Opening a second consumer or changing one template currently releases the editor's registry and rebuilds discovery for the entire open scope, including components whose inputs are unchanged.

## What Changes

- Keep one resident registry per workspace, connection and canonical project. Let it adopt successive synchronized server programs while preserving verified module edges, registration evidence and unaffected component records.
- Separate current template inputs from reusable discovery data. Closing a tab removes its template output. Losing actual program membership or a registration invalidates the corresponding evidence.
- Check required source text before expensive preparation and verify all contributors before committing a successor. Publish the new context and view together and drain previous readers safely.
- Prove reuse through object identity and work counters. Compare results with fresh discovery on equivalent inputs and measure cold open, opening a second consumer and editing the first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts7-component-discovery` extends selective invalidation and lazy member resolution to successive owner-supplied programs.
- `component-registry` adds transactional refresh within a server-backed project, with explicit isolation and lifetime guarantees.
- `editor-host-orchestration` retains eligible project state across reconciliations and rejects unsynchronized candidates before publication.

## Impact

The engine's embedded integration, the core server API, the VS Code host and their tests and documentation change. Standalone discovery, spawned overlay operations, CLI behavior and existing one-shot server callers keep their contracts. No additional compiler, SDK requirement or editor setting is proposed.

The host still reconciles all residents. Selective scheduling across projects belongs to #71, coverage messages to #72, queue isolation to #73, template batching to #49 and cold AST transfer optimization to #54.
