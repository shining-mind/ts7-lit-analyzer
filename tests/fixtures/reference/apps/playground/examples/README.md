# Playground examples

These separately selected examples are not part of the preview application's TypeScript project. After installing the reference workspace and building the repository, inspect the current strict-profile output from the repository root:

```sh
cd tests/fixtures/reference/apps/playground
node ../../../../../packages/analyzer-cli/dist/bin.js --project examples/tsconfig.json --strict --format list --no-color examples/cases.ts
```

`packages/analyzer-cli/e2e/playground.test.ts` asserts the complete output, including incomplete coverage and the UTF-16 slot range after the non-BMP character. Current findings document behavior; they do not establish that all findings are intended policy.

| Example                                                | Focused evidence or open issue                                                                                                                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tuple and Array converter; numeric assignment          | `no-incompatible-property-type/rule.test.ts`, `no-incompatible-type-binding/rule.test.ts`; [#117](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/117)                                                                    |
| Global `Function` listener                             | `no-noncallable-event-binding/rule.test.ts`; [#116](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/116)                                                                                                                  |
| Readonly field and native `readOnly` versus `readonly` | `no-unknown-property/rule.test.ts`; [#112](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/112), [#114](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/114). The field currently has incomplete coverage.    |
| Boolean data attribute                                 | `no-invalid-boolean-binding/rule.test.ts`; [#108](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/108)                                                                                                                    |
| Named slot, unknown tag, SVG case and attributes       | `no-unknown-slot/rule.test.ts`, `no-unknown-tag-name/rule.test.ts`, `no-unknown-attribute/rule.test.ts`                                                                                                                               |
| Embedded style, CSS template and `styles.css`          | `packages/analyzer-core/test/css.test.ts`; [#98](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/98). The CLI accepts TypeScript and JavaScript sources, not standalone CSS; `styles.css` is an editor-only manual input. |

To reproduce [#99](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/99), run the same command with `examples/property-options.ts`. Compare the referenced and inline forms. Both should recognize `aka`, reject a number assigned to `.label` and warn about `typo`. The referenced form currently reports incomplete coverage for both attributes. The tests marked `FIXME #99` specify the expected behavior.

Each confirmed regression belongs in a focused unit or integration test at the responsible layer. This example and a representative E2E scenario complement that primary test; they do not replace it. The list above links unresolved policy to its issue rather than asserting the desired outcome has already shipped.
