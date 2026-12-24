# Reference shop

This standalone pnpm workspace uses synthetic data and local assets. From this directory run:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm dev
```

Open the printed local URL. Catalog selects a card; Offers selects a card and opens a Material dialog. Playground toggles a boolean presence binding. The library build emits the UI package's JavaScript, declarations and declaration maps. The solution includes an independent project-reference consumer in `apps/references`.

To inspect the same sources directly, open this folder in VS Code after setup and enable the TypeScript Native Preview extension. Select the workspace TypeScript SDK using the Native Preview SDK selector. Alternatively build the repository, open its root, and run **Reference workspace** with F5. The launch opens this folder in an Extension Development Host. Open [the reference consumer](apps/references/src/main.ts). Complete `action-` and hover over `action-label`. Go to Definition should open the inherited `label` field in [ActionBase](packages/ui/src/abstract/action-base/action-base.ts). On the imported `Action` alias it should open [ShopAction](packages/ui/src/components/shop-action/shop-action.ts). A real host is required to validate these editor operations.

## UI package

The [public entry](packages/ui/src/index.ts) only re-exports symbols. Each component owns its tag registration and tag map entry under `src/components/<tag>/<tag>.ts`. The decorated base lives under `src/abstract` and the emphasis mixin under `src/mixins`. The [manifest](packages/ui/custom-elements.json) names the emitted component modules.

The base uses inline decorator options for `action-label` and a shared constant for `action-disabled`. In the compiled consumer only the first alias appeared in completion. To reproduce the difference on the same field, extract the label options to a constant with `as const` in a disposable copy, rebuild the UI package and repeat the completion. This is tracked in [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99).

## Editor scenarios

Use `pnpm fixtures:reference` at the repository root to prepare the editor examples. [Search](apps/playground/search/src/filters.ts) tests imports and navigation through [Popover](packages/popover/src/popover.ts) to [Headless](packages/headless/src/base.ts). The [optional filters](apps/playground/search/optional/) enter the project only when imported. [Rules](apps/playground/rules/tsconfig.json) inherits two [package configurations](packages/rules/package.json). [Actions](apps/playground/actions/src/action.ts) and [Buttons](apps/playground/buttons/src/button.ts) exercise installed JavaScript and declarations.

Each example has its own TypeScript project. Deliberate errors stay outside the preview application. Setup creates the special package layouts in `node_modules/@demo`. Use a disposable copy for [manual edits](../../../docs/editor-acceptance.md).

## Examples and expectations

- [Selection preview](apps/catalog/src/selection-preview.ts) and [selection total](apps/catalog/src/selection-total.ts) use the same [counter](apps/catalog/src/counter.ts). Both start with valid bindings. Inject failures only in a disposable copy. Offers does not import the counter.
- `packages/components/src/product-card.ts` defines the shared `.item` property consumed by both Catalog and Offers. `apps/playground/tsconfig.json` selects only its own `src/main.ts` and does not include that card.
- Catalog combines keyed repetition, conditional rendering, references, typed selection events, a custom price directive and a compiled UI wrapper. The inline navigation icon demonstrates [#105](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/105); the current analyzer reports an incompatible binding despite the valid literal. The `repeat` expression also currently reports incomplete child semantics ([#115](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/115)). These are observed gaps, not expected successes.
- Offers imports Material dialog directly alongside the shared card. The default CLI profile currently reports no findings.
- Playground's `?data-active` demonstrates [#108](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/108). The current default profile reports one `no-invalid-boolean-binding` finding on `data-active`. Inspect actual attribute presence in the browser; this finding is tracked, not suppressed.

[Playground examples](apps/playground/examples/README.md) are selected separately under the strict profile.

For confirmed bugs, the primary regression belongs at the responsible unit or integration layer. The reference example is a representative product scenario for shared CLI/editor E2E and manual inspection, not a replacement for focused assertions. Other planned cases and unresolved gaps are listed in the [case map](../../../docs/research/2026-12-24-reference-workspace.md).
