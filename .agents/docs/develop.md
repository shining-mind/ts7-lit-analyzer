# Source development requirements

## General style

- Follow the [Google JavaScript Style Guide](https://google.github.io/styleguide/jsguide.html) where applicable, together with the surrounding code's naming conventions, structure, and established patterns.
- Separate logical steps with blank lines. Insert one blank line after a multiline statement (a multiline object or array literal, a wrapped expression or call, a loop or conditional block) before the next statement, and between distinct steps such as consecutive loops. Keep closely related single-line statements together without blank lines. This is a local refinement of Google style §4.6.1 for readability; Prettier preserves author-inserted blank lines but never adds them, and no lint rule enforces this.
- Prefer clear, simple, readable code and descriptive names over clever or compressed implementations. Do not shorten names merely to reduce source size.
- Use braces for conditional bodies. Spell out two or three peer cases with `if`/`else` branches. Use early returns when they remove nesting or isolate an exceptional case. Give complex conditions meaningful names.
- Defer conversions, allocations and checker queries until the branch that consumes their results. Reuse shared semantic facts within their snapshot.
- Prefer if/else branching over `continue`/`break` when the loop logic folds into clean branching. Early `return` (such as search exits) and `break` in switch cases are unaffected.
- Default to no comments. Add comments for non-obvious rationale or constraints, emphasizing why rather than what. If a comment would only narrate the code, improve its structure or names instead.
- Write comments that document a declaration (class, interface, function, type alias) as JSDoc (`/** ... */`) above it. Comments about the file as a whole (such as file headers) and inline rationale inside bodies stay `//` comments.
- Keep modules focused and public contracts explicit. Avoid unrelated refactoring.
- Keep fixtures and examples self-contained, reproducible, and free of private paths or services.

## TypeScript

- Keep strict compiler options enabled. Prefer `unknown` over `any` and `object` over `Object`.
- Prefer named type aliases to complex inline types.
- Use standard ESM and explicit `.js` extensions for relative TypeScript imports.
- Target `esnext` where compatible with the runtime and editor hosts; do not use TypeScript for downlevel compilation. Document host-specific exceptions.
- Use TypeScript only for types. Do not introduce enums, namespaces, parameter properties, or other runtime-only TypeScript constructs where standard JavaScript suffices.

## Lit and SCSS

- Follow Lit runtime semantics and existing component patterns; do not infer behavior from template syntax alone.
- Preserve reactive property types, attribute aliases, converter behavior, and metadata provenance in analyzer models.
- Keep SCSS templates and style regions mapped to their original source ranges, including interpolations and incomplete input.
- Follow the surrounding SCSS naming, nesting, custom-property, and `::part` conventions. Prefer simple selectors and avoid unnecessary specificity.
- Do not claim CSS formatting, folding, or validation parity unless the corresponding behavior and tests establish it.

## Private property prefixes

Apply these conventions only where property minification, subclassing, or cross-version sharing makes them applicable; do not impose browser-library minification conventions blindly on Node.js hosts.

- Prefix most TypeScript-`private` properties with `_` when they are intended for property minification.
- Prefix private properties shared between different library versions with `_$`. Register them in the host's stable-property mechanism where one exists so their minified names remain stable across releases. Use an internal annotation when TypeScript cannot mark them private for type reasons.
- Prefix private fields with `__` on exported classes intended for subclassing outside their defining package when package-level minification namespacing is required.

## Dependencies

- Declare every direct dependency in the consuming package and respect normal package exports.
- Do not add a dependency without confirming that the required capability is missing and recording why the dependency is appropriate.
- Use exact versions for all direct external dependencies; do not use `^`, `~`, tags, or open ranges. The workspace enforces `saveExact`.
- Do not install or update to a package version published less than 14 days ago. The workspace enforces `minimumReleaseAge: 20160`; choose an older compatible release rather than bypassing the policy.
- Keep dependency installation within the workspace supply-chain policies: public npm registry, locked exact resolutions, no exotic transitive sources, no trust downgrades for releases from the past year, and no unapproved dependency build scripts. Do not add package exceptions without an explicit reviewed rationale. The sole current build-script exception is `@vscode/vsce-sign`, whose reviewed postinstall copies the optional platform-specific signing binary required by VSIX packaging.

## Tests and validation

- Add or update meaningful positive and negative tests for changed behavior when the applicable test workflow exists.
- Check for focused tests and undeclared dependencies during review. The [current lint rules](../../docs/linting.md#known-differences-and-gaps) do not enforce either check.
- Give each rule example one behavior to check. Use separate `valid` and `invalid` entries in the rule's own `rule.test.ts`. Mark exactly one UTF-16 diagnostic range in each invalid example using [TypeScript FourSlash-style markers](../../packages/analyzer-core/README.md#adding-a-rule). The helper runs both discovery modes.
- Keep interactions such as rule precedence, session isolation, suppression and multiple diagnostics in [integration tests](../../tests/lit-rules.test.ts). For legacy cases, preserve the original trigger and document intentional differences.
- Place each package unit test next to the module it exercises. Use the [temporary project builder](../../tests/project-builder.ts) for isolated filesystem cases. Keep persistent fixture projects out of packages. For each confirmed regression, add the primary unit or integration test and a representative product E2E example. Use a fresh copy of the [reference workspace](../../tests/README.md#choose-a-fixture) for scenarios shared across products or measurements. Keep real TypeScript sessions in integration and verify the built product in E2E.
- Follow the [test layout](../../tests/README.md). Use Vitest with explicit imports, restore spies and register cleanup with `onTestFinished`. Import TypeScript helpers through relative `.js` paths. Vitest and `tsx` resolve them from source. Use `node --import tsx/esm` for child processes that execute TypeScript with these imports. Keep product subprocesses on plain Node. Keep strict checking separate with `pnpm typecheck`. Preserve direct Node resolution for public and installed artifacts and the real VS Code host for editor behavior.
- Keep test launchers, editor drivers and shared helpers in strict TypeScript. Typecheck them in the owning test project. Use `runSourceTests` for development drivers that import source through relative `.js` paths. Check the actual installed package with its native loader. Keep generated JavaScript inputs and distribution assets in their required format.
- Keep the [reference workspace](../../tests/fixtures/reference/README.md) organized under `apps/` and `packages/`. Place deliberately invalid examples under a separately selected project in `apps/playground/`. Give optional imports descriptive component filenames, class names and tags. Have setup helpers materialize special installation shapes and mutate only disposable copies.
- Test source ranges, unsaved changes, invalidation, and incomplete inputs where relevant.
- Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm test` when applicable.
- Verify package portability with packed artifacts when package metadata or dependencies change.
- Validate editor behavior in a real Extension Development Host. Do not substitute mocks for VS Code integration verification.
