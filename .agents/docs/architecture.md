# Monorepo layers and boundaries

Read this document before deciding where code should live or which package owns a responsibility. For semantic design, milestones, and unverified assumptions, read `docs/architecture.md`.

## Package responsibilities

- `packages/analyzer-core/` owns host-independent contracts (adopted from the discovery engine), the component registry, template analysis, rules, shared language-service results, and the single-project registry session. It consumes `cem-analyzer-ts7` directly through its declared root and `./embedded` exports and must not depend on the CLI or VS Code. Host policies such as open-file tracking, scheduling, and multi-project routing stay in the hosts.
- `packages/cem-analyzer-ts7/` owns the independently extractable CEM-based web-component discovery engine, including its discovery-specific TS7 snapshots, module closure, checker operations, and built-in framework strategies for public API discovery. Keep Lit usage checks in the core. Discovery can extract neutral tagged-template records on request. Do not infer public metadata from markup or consumer selectors. It must not depend on other workspace packages.
- `packages/analyzer-cli/` owns command-line configuration, project and file selection, output, and exit codes. It consumes the shared core rather than implementing analysis independently.
- `packages/vscode-extension/` owns editor activation, providers, transport, grammars, settings, and Extension Host integration. It consumes shared analysis results and must not duplicate analyzer semantics.

The engine has no workspace dependency. The core owns one TS7 client per spawned registry session or per shared `analyzer-core/server` connection. Server-backed project sessions use independent leases. Keep the server entry point usable from Node.js without editor state. The extension checks readiness for open files. Core embeds discovery on the same project context. Keep the native integration contract in `cem-analyzer-ts7/embedded`. Keep native objects out of the root session interfaces, CEM records, registry views and host results.

## Snapshot ownership

- Context ownership is independent of root selection and eager or lazy collection. The direct discovery entry point owns its client. Embedded discovery borrows the core's context and only detaches on disposal.
- Publish a replacement context and registry view synchronously. Preserve the current view until commit. Keep a read lease through pending native work, including cancellation, eviction and shutdown.
- Use the captured checker directly for Lit rules in the core. Adopt only the current view returned by the operation’s own enrichment. Validate the final generation before returning diagnostics or features, including empty results.
- Construct snapshot services once for the final TS7 program. Keep component traversal in `ComponentCollector` and lazy member resolution in `MemberTypeResolver`. Use the same `SnapshotSemantics` for checker operations and expression lookups.
- Keep the snapshot service, handle store and neutral contracts free of CEM, strategy and discovery imports, including type-only dependencies. Run `node --test packages/cem-analyzer-ts7/test/snapshot-semantics.test.ts` after building to verify this boundary.
- Discovery determines successor eligibility. Preserve distinct references for different owners, members and roles even for identical native types. Keep expression references snapshot-local. Test reuse and invalidation in both eager and lazy modes.

## Package and dependency boundaries

- Declare every direct dependency in the consuming package and import through normal package exports.
- Keep pnpm workspace machinery at the repository boundary and verify packed artifacts before claiming portability.
- Do not add editor, CLI, or TypeScript runtime dependencies to packages that do not consume them. Pin the same exact TypeScript runtime in the core and discovery packages. Use one final program and checker per snapshot. Do not start a second client for template analysis.
