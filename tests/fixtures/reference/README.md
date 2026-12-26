# Reference shop

This standalone pnpm workspace uses synthetic data and local assets. From this directory run:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm dev
```

Open the printed local URL. Catalog selects a card; Offers selects a card and opens a Material dialog. Playground toggles a boolean presence binding. The library build emits the UI package's JavaScript, declarations and declaration maps. The solution includes an independent project-reference consumer in `apps/references`.

To inspect the sources directly, open this folder after setup, enable TypeScript Native Preview and select the workspace TypeScript SDK.

To debug the analyzer, install Native Preview, run `pnpm build` and `pnpm fixtures:reference` from the repository root, and launch **Reference workspace** with F5. The [pre-launch task](../../../.vscode/tasks.json) prepares a dedicated Extension Development Host profile in `.test-dist/f5`. It reads the relative SDK path from [workspace settings](.vscode/settings.json) so Native Preview can use the local SDK on the first launch. Each launch regenerates the development profile's settings. Your usual VS Code profile stays unchanged.

Open [the reference consumer](apps/references/src/main.ts). Complete `action-` and hover over `action-label`. Go to Definition should open the inherited `label` field in [ActionBase](packages/ui/src/abstract/action-base/action-base.ts). On the imported `Action` alias it should open [ShopAction](packages/ui/src/components/shop-action/shop-action.ts). A real host is required to validate these editor operations.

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

## Find a regression

Use [the CLI app checks](../../../packages/analyzer-cli/e2e/reference-apps.test.ts) and [the shared editor driver](../../editor/shared-card-driver.ts) for saved application results. The [Playground guide](apps/playground/examples/README.md) lists the separate strict project and its focused tests. The following entries connect the original [scenario map](../../../docs/research/2026-12-24-reference-workspace.md#scenario-selection) to executable checks.

| Open in the workspace                                   | Inspect                                                                                                                                                                                                                                                                                                   | Focused evidence                                                                                                                                    |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Catalog](apps/catalog/src/main.ts)                     | Inline icon array (#105), typed selection, conditional rendering, references and keyed list (#111, #115). The CLI reports one binding error and one coverage gap.                                                                                                                                         | [Binding rule](../../../packages/analyzer-core/src/template/rules/no-incompatible-type-binding/rule.test.ts), [directives](../../lit-rules.test.ts) |
| [Offers](apps/offers/src/main.ts)                       | Material dialog property, events, slots and shared card. Select a product and open and close the dialog. No initial CLI findings.                                                                                                                                                                         | [Registry](../../registry-integration.test.ts), [native editor startup](../../../packages/vscode-extension/e2e/cem-startup-driver.ts)               |
| [Product card](packages/components/src/product-card.ts) | Changing the superclass argument to string affects both consumers and leaves Playground unchanged (#107). The [write examples](apps/playground/examples/bindings.ts) use the inherited `amount` alias and asymmetric `quantity` getter/setter (#100, #129).                                               | [Template semantics](../../template-analysis-integration.test.ts)                                                                                   |
| [Compiled action](apps/references/src/main.ts)          | Complete and hover the inline alias and follow the renamed export to its source. Compare the unresolved constant options (#99, #113).                                                                                                                                                                     | [Inheritance](../../declaration-inheritance.test.ts), [reference host](../../editor/reference-driver.ts)                                            |
| [Playground](apps/playground/src/main.ts)               | Toggle attribute presence in the browser (#108). Check the [strict cases](apps/playground/examples/cases.ts) for tuple, event, readonly, SVG, CSS and native controls, and the [event evidence example](apps/playground/examples/event-evidence.ts) for declaration edits and incomplete coverage (#129). | [CLI examples](../../../packages/analyzer-cli/e2e/playground.test.ts), [CSS](../../../packages/analyzer-core/test/css.test.ts)                      |
| [Price directive](packages/directives/src/index.ts)     | The card formats a local price. [Directive examples](apps/playground/examples/directives.ts) separate three coverage entries from Problems (#106, #109).                                                                                                                                                  | [Template analysis](../../template-analysis-integration.test.ts), [rule interaction](../../lit-rules.test.ts)                                       |

The manual checklist also covers [edits to two open consumers](../../../docs/editor-acceptance.md). The [saved change](../../scenarios/catalog.ts) uses the selection preview and total. Their shared counter is local to Catalog. The shared card scenario above exercises two different applications.
