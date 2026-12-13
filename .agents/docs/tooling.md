# Tooling commands

Use the workspace scripts rather than invoking package-specific tool binaries directly. The repository requires Node 26 and pnpm 12.14.0.

- `pnpm build` — compile all packages. Run before tests that consume compiled outputs and before validating package artifacts.
- `pnpm typecheck` — run TypeScript checks without emitting files. This is independent of Oxlint.
- `pnpm lint` — run Oxlint with the repository configuration. Do not treat it as a type check or proof of exact ESLint parity.
- `pnpm format` — format the workspace with Prettier when the requested changes permit broad formatting; otherwise format only the files you changed with `pnpm exec prettier --write <paths>`.
- `pnpm format:check` — verify formatting without modifying files.
- `pnpm perf:setup` — install the two isolated performance fixtures from their frozen lockfiles.
- `pnpm perf` — build and run the [local performance scenarios](./performance.md) serially. Select scenarios by name, e.g. `pnpm perf template large`. Keep benchmarks separate from parallel tests.
- `pnpm test` — run smoke/build first, then run baseline, discovery, packaging, and e2e suites in parallel.
- `pnpm test:smoke` — build all packages, run analyzer and CLI smoke tests, then run repository package-entry smoke tests.
- `pnpm --filter @ts7-lit-analyzer/analyzer-core test:smoke` and `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke` — build the selected package and its workspace dependencies, then run only its smoke tests with Node 26 `node --test` executing TypeScript directly.
- `pnpm test:baseline` — install the isolated legacy fixture with its frozen lockfile, run the legacy CLI baseline, then run upstream legacy scenarios directly as TypeScript with Node 26 and `node:test` with pinned TypeScript 5.2.2. This establishes the legacy baseline, not TS7 correctness.
- `pnpm test:discovery` — install the isolated webcomponents fixture with its frozen lockfile, build and run the `cem-analyzer-ts7` package tests, then run the shared public-API discovery integration tests.
- `pnpm test:packaging` — pack all packages, install their archives into an isolated offline consumer, execute the CLI, and verify the VSIX contents. Run `pnpm build` first when using this command independently.
- `pnpm test:e2e` — run the Mocha smoke test in a real, isolated VS Code Extension Development Host through `test:vscode`. Run `pnpm build` first when using this command independently. The first run downloads the pinned VS Code version.
- `pnpm --filter ts7-lit-extension probe:native-preview` and `pnpm --filter ts7-lit-extension test:providers` — verify the real API pipe and production providers in isolated development hosts. Follow the [archive and fixture setup](../../packages/vscode-extension/README.md#local-verification). Run both separately from `pnpm test:e2e` for editor changes.
- `pnpm test:vscode` — run the extension-specific VS Code test command; prefer `test:e2e` for host-independent workflow selection.

Run the checks applicable to the changed files and behavior. Before delivering a change, run the standard validation set when applicable: build, typecheck, lint, format check, and tests. Do not claim editor integration from these commands; VS Code behavior requires a real Extension Development Host.

The lint rule mapping and known differences are documented for contributors in `docs/linting.md`; read it only when changing or evaluating the lint configuration itself.
