# Event listeners typed as Function

Does Lit accept a handler annotated with TypeScript's global `Function`? **The legacy CLI and the corrected TS7 CLI both accept it.** They also accept a function with an explicit signature and an object with a callable `handleEvent`. Both retain the error on `42`. This [#116](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/116) comparison supplies listener evidence for [#11](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/11).

## CLI and editor results

On 2026-12-25 both tools analyzed the exact source from #116. The selected file `src/listeners.ts` was the project's only source root. The program also used strict TypeScript, DOM declarations and the dependencies imported through `lit` 3.3.2. The two rule profiles produced identical results for each build.

| Analyzer                                    | Default and strict errors | Event names               |
| ------------------------------------------- | ------------------------: | ------------------------- |
| Legacy 2.0.3 with TypeScript 5.2.2          |                         1 | `click` on line 10        |
| TS7 at `fc54e90` with TypeScript 7.1.0-beta |                         2 | `click` on lines 7 and 10 |
| TS7 with #116 and the same compiler         |                         1 | `click` on line 10        |

All six runs exited 1. The legacy list starts at `10:14` with a zero-based column. TS7 reports `10:15–10:20` with one-based columns and an exclusive end. The [reference example](../../tests/fixtures/reference/apps/playground/examples/listeners.ts) exports the same four templates as an array. This moves the remaining error to `11:17–11:22` in TS7 and `11:16` in legacy. The [CLI checks](../../packages/analyzer-cli/e2e/playground.test.ts) also verify that disabling the rule removes the error and returns 0. In a VS Code 1.140.0 Extension Development Host, the [edit test](../../tests/editor/shared-card-driver.ts) changed the first annotation to `number` and restored `Function` without saving. The error on `8:17–8:22` appeared and cleared, leaving the line 11 error in place.

## Why identity matters

The [probe](./2026-12-25-global-function-listeners-probes/run.mjs) compares type identities in a single checker snapshot. The global type, its alias and a method typed with that alias had no call signatures. Each had the global type ID. A module-local interface named `Function` also had no signatures and had a different ID. An explicit callback had one signature.

Lit calls either the function or the object's `handleEvent` method in `lit-html` 3.3.3's `EventPart`. The [rule cases](../../packages/analyzer-core/src/template/rules/no-noncallable-event-binding/rule.test.ts) preserve errors for unrelated local types and mixed numeric alternatives. [Integration cases](../../tests/lit-rules.test.ts) keep unknown or unresolved evidence separate. The broad type supplies no contextual parameter or event payload guarantee. The legacy comparison covers the four saved bindings only.

## Reproduce

Run from the repository root with Node 26.12.1 and pnpm 12.14.0. To check the array variant, copy the reference example to `$sample/src/listeners.ts` in place of the source below.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm fixtures:legacy
node docs/research/2026-12-25-global-function-listeners-probes/run.mjs
mkdir -p .test-dist
sample=$(mktemp -d .test-dist/listeners.XXXXXX)
mkdir "$sample/src"
cp tests/fixtures/legacy/package.json tests/fixtures/legacy/tsconfig.json "$sample/"
ln -s "$PWD/tests/fixtures/legacy/node_modules" "$sample/node_modules"
cat > "$sample/src/listeners.ts" <<'LISTENERS'
import {html} from 'lit';

declare const handler: Function;
declare const listener: (event: Event) => void;
declare const objectListener: {handleEvent(event: Event): void};

html`<button @click=${handler}></button>`;
html`<button @click=${listener}></button>`;
html`<button @click=${objectListener}></button>`;
html`<button @click=${42}></button>`;
LISTENERS
cli="$PWD/packages/analyzer-cli/dist/bin.js"
(
  cd "$sample" || exit 1
  node "$cli" --format list --no-color src/listeners.ts
  node "$cli" --strict --format list --no-color src/listeners.ts
  ./node_modules/.bin/lit-analyzer src/listeners.ts --format list --noColor
  ./node_modules/.bin/lit-analyzer src/listeners.ts --strict --format list --noColor
)
```
