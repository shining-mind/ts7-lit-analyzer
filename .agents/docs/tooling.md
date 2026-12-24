# Tooling commands

Use the workspace scripts rather than invoking package-specific tool binaries directly. The repository requires Node 26 and pnpm 12.14.0.

- `pnpm build` — compile all packages. Run before tests that consume compiled outputs and before validating package artifacts.
- `pnpm typecheck` — run TypeScript checks without emitting files. This is independent of Oxlint.
- `pnpm lint` — run Oxlint with the repository configuration. Do not treat it as a type check or proof of exact ESLint parity.
- `pnpm format` — format the workspace with Prettier when the requested changes permit broad formatting; otherwise format only the files you changed with `pnpm exec prettier --write <paths>`.
- `pnpm format:check` — verify formatting without modifying files.
- `pnpm perf:setup` — install the two isolated performance fixtures from their frozen lockfiles.
- `pnpm perf` — build and run the [local performance scenarios](./performance.md) serially. Select scenarios by name, e.g. `pnpm perf template large`. Keep benchmarks separate from parallel tests.
- `pnpm perf:compare --base main template edit large` — compare two isolated builds in alternating pairs. Omit the scenario names to run all nine core and parser scenarios. See [paired comparisons](./performance.md#compare-two-revisions) for working tree, branch and JSON options.
- `pnpm test` — run smoke/build and prepare the shared fixtures and VS Code download before parallel baseline, discovery, registry, packaging and e2e suites. This command, `test:packaging`, `test:vscode` and `test:e2e` require the [editor prerequisites and pinned Native Preview archive](../../packages/vscode-extension/README.md#native-preview-archive).
- `pnpm test:smoke` — build all packages, run analyzer and CLI smoke tests, then check package entry points and the performance harness. Use `node --test tests/performance/*.test.mjs` for the harness alone. After changing it, exercise both `pnpm perf template` and `pnpm perf:compare --base HEAD --pairs 2 template`. Two pairs check execution only.
- `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke` and `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke` — build the selected package and its workspace dependencies, then run only its smoke tests with Node 26 `node --test` executing TypeScript directly.
- `pnpm test:rules` — after `pnpm build` and legacy fixture setup, run the focused `rule.test.ts` cases in the core rule directories. Node runs the tests directly. The core build compiles their shared fixture and test-only rule to `.test-dist/` so tests can import JavaScript without shipping test code in `dist/`. Included in `pnpm test:baseline`.
- `pnpm test:baseline` — after `pnpm build`, install the isolated legacy fixture with its frozen lockfile, run the focused rules, TS7 integration tests and legacy CLI baseline, then run upstream legacy scenarios with pinned TypeScript 5.2.2. Report upstream skips separately.
- `pnpm test:discovery` — install the isolated webcomponents fixture with its frozen lockfile, build and run the `cem-analyzer-ts7` package tests, then run the shared public-API discovery integration tests.
- `pnpm test:packaging` — pack all packages, install their archives into an isolated offline consumer, execute the CLI, verify the bundled VSIX and run its installed entry in a clean profile. Run `pnpm build` first when using this command independently.
- `pnpm test:e2e` — run the Mocha orchestration tests, native-preview probe and root parity test in isolated VS Code development hosts. Run `pnpm build` first when using this command independently. The first run downloads the pinned VS Code version.
- `pnpm test:parity` — after `pnpm build`, run the real provider suite with the pinned Native Preview archive and compare its Problems report with the CLI on the same saved project. This root test owns the comparison.
- `pnpm --filter ts7-lit-extension probe:native-preview` and `pnpm --filter ts7-lit-extension test:providers` — verify the real API pipe and production providers in isolated development hosts. Follow the [archive and fixture setup](../../packages/vscode-extension/README.md#local-verification). Use these commands for focused checks.
- `pnpm --filter ts7-lit-extension package:vsix` and `pnpm --filter ts7-lit-extension test:installed` — build the release archive after `pnpm build` and check that exact archive in an independent profile.
- `pnpm test:vscode` — run the extension-specific VS Code test command; prefer `test:e2e` for host-independent workflow selection.

Run the checks applicable to the changed files and behavior. Before delivering a change, run the standard validation set when applicable: build, typecheck, lint, format check, and tests. Do not claim editor integration from these commands; VS Code behavior requires a real Extension Development Host.

When updating Oxlint or the upstream Lit baseline, recheck the [rule mapping and known gaps](../../docs/linting.md#oxlint-mapping) against the configuration.

For editor checks, reuse a valid `NATIVE_PREVIEW_VSIX` or follow the [extension setup](../../packages/vscode-extension/README.md#native-preview-archive). Keep the user's VS Code profile unchanged. Never bypass the digest or platform checks.
