# Tooling commands

Use the workspace scripts rather than invoking package-specific tool binaries directly. The repository requires Node 26 and pnpm 12.14.0.

- `pnpm build` — compile all packages. Run before tests that consume compiled outputs and before validating package artifacts.
- `pnpm typecheck` — check source and tests without emitting files. In a fresh checkout run `pnpm build` first because integration tests import declarations from the built packages. A full `pnpm test` already builds them.
- `pnpm lint` — run Oxlint with the repository configuration. Do not treat it as a type check or proof of exact ESLint parity.
- `pnpm format` — format the workspace with Prettier when the requested changes permit broad formatting; otherwise format only the files you changed with `pnpm exec prettier --write <paths>`.
- `pnpm format:check` — verify formatting without modifying files.
- `pnpm perf:setup` — prepare the pinned reference workspace and build its libraries. Use the shared pnpm store. When the sandbox prevents access, request escalation for pnpm instead of creating a project-local store.
- `pnpm test:perf` prepares the reference and builds the products before [local measurements](./performance.md). `pnpm perf` reuses a prepared reference. Run all measurements serially, apart from builds and functional tests.
- `pnpm perf:compare --base main --affected --list` previews coverage. Remove `--list` for isolated alternating comparisons. Capture existing edits before work. See [paired comparisons](./performance.md#compare-two-revisions) for source selection and evidence.
- Use the [suite map and selection examples](../../tests/README.md). Unit projects run from source without a build. Import the isolated module directly and keep real workspace dependencies in integration. Never alias workspace exports or production `dist` imports to source. Keep package test selection in the local Vitest configuration.
- Let `pnpm test` build and prepare inputs once, then run its two queues together. Keep the extension and cross-host checks serial in the editor queue. Run shared checks and offline installation in the other queue, followed by the remaining packages in dependency order. Named suites keep workspace concurrency one. Avoid concurrent writes to shared builds or fixtures.
- Use the [desktop driver](../../packages/vscode-extension/test/helpers/desktop-driver.ts) for new VS Code scenarios. Forward the Vitest context so cancellation reaches the host. Create profiles under the driver's temporary directory and use `releaseDesktopRoot` to leave managed cleanup to the owner. Resolve repository inputs from the module or repository root because each driver has its own working directory.
- Use `pnpm test:unit`, `pnpm test:integration` or `pnpm test:e2e` for one functional category. For one package, run `pnpm --filter <package> test`. Pass Vitest filters to the owning package, e.g. `pnpm --filter @ts7-lit-analyzer/analyzer-core test:unit semantics.unit.test.ts`.
- Workspace `pnpm test`, `pnpm test:integration` and `pnpm test:e2e` require the [pinned archive and desktop](../../packages/vscode-extension/README.md#native-preview-archive). Use the [desktop-independent sequence](../../tests/README.md#check-without-a-desktop) without VS Code. Only the workspace runs CLI and editor comparisons.
- Run `pnpm --filter ts7-lit-extension test:integration` for the real in-process Vitest suite. Select a file or append `-t` for a test name. Run `pnpm --filter ts7-lit-extension test:e2e` for native drivers and the installed VSIX. Use [the isolation matrix](../../tests/README.md#real-vs-code-runs) before combining desktop scenarios. Keep built packages and fixtures current. No separate test build is needed.
- Run the [historical comparisons](../../docs/parity.md#reproducible-baseline) manually. Keep current TS7 regressions required and independent of the optional historical directory.
- Run `pnpm exec vitest run --config tests/vitest.config.ts tests/performance/` after preparing products and the reference. Exercise the affected scenarios with both entry points. Two pairs verify execution only. Check redirected JSON, `pnpm perf:report <file> --format markdown` and failed contract output after changing the report.
- `pnpm --filter ts7-lit-extension probe:native-preview` and `pnpm --filter ts7-lit-extension test:providers` — verify the real API pipe and production providers in isolated development hosts. Follow the [archive and fixture setup](../../packages/vscode-extension/README.md#local-verification). Use these commands for focused checks.
- `pnpm --filter ts7-lit-extension package:vsix` and `pnpm --filter ts7-lit-extension test:installed` — build the release archive after `pnpm build` and check that exact archive in an independent profile.

Run the checks applicable to the changed files and behavior. Before delivering a change, run the standard validation set when applicable: build, typecheck, lint, format check, and tests. Do not claim editor integration from these commands; VS Code behavior requires a real Extension Development Host.

When updating Oxlint or the upstream Lit baseline, recheck the [rule mapping and known gaps](../../docs/linting.md#oxlint-mapping) against the configuration.

For editor checks, reuse a valid `NATIVE_PREVIEW_VSIX` or follow the [extension setup](../../packages/vscode-extension/README.md#native-preview-archive). Keep the user's VS Code profile unchanged. Never bypass the digest or platform checks.
