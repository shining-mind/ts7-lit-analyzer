# Lit Array conversion on tuple properties

Does the built-in `Array` converter work for mutable and readonly tuples? **Both forms pass.** Only the numeric field in the [panel](../../tests/fixtures/reference/apps/playground/examples/tuple-properties.ts) needs a diagnostic. This comparison covers [#117](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/117) for the [alpha review](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/11).

## Evidence

On 2026-12-25 the two CLIs analyzed identical saved input. `src/panel.ts` was the only selected file and configured source root. The program also included the DOM library and dependencies from `lit` and `lit/decorators.js`. Experimental decorators and compiler strictness were enabled in both rule profiles.

| Analyzer                                    | Default    | Strict   | Properties reported         |
| ------------------------------------------- | ---------- | -------- | --------------------------- |
| Legacy 2.0.3 with TypeScript 5.2.2          | 1 warning  | 1 error  | `bad`                       |
| TS7 at `ab6fe8e` with TypeScript 7.1.0-beta | 3 warnings | 3 errors | `pair`, `frozenPair`, `bad` |
| TS7 with #117 and the same compiler         | 1 warning  | 1 error  | `bad`                       |

Both CLIs exited 0 in the default profile and 1 in strict mode. The [legacy list formatter](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/cli/format/list-diagnostic-formatter.ts) prints a zero-based column. Its `10:19` starts at the same `Array` as TS7's one-based, end-exclusive `10:20–10:25`. The [CLI test](../../packages/analyzer-cli/e2e/playground.test.ts) checks both profiles and the disabled rule. The [editor test](../../tests/editor/shared-card-driver.ts) verified the strict error on exactly that token in a VS Code 1.140.0 Extension Development Host.

The [probe](./2026-12-25-tuple-array-converters-probes/run.mjs) resolves each field once and checks both predicates on its type in the same TS7 snapshot.

| Fields               | `checker.isArrayType(type)` | `type.isTupleType()` |
| -------------------- | --------------------------- | -------------------- |
| `pair`, `frozenPair` | false                       | true                 |
| `list`, `frozenList` | true                        | false                |
| `bad`                | false                       | false                |

The [legacy rule](https://github.com/runem/lit-analyzer/blob/a518bf7c84ac338a7e8ab3db9dad006c06144426/packages/lit-analyzer/src/lib/rules/no-incompatible-property-type.ts) accepts both arrays and tuples. Lit 3.3.2 uses JSON conversion for `Array` in `@lit/reactive-element` 2.1.2. This cannot guarantee the length or element types of decoded values. The [binding tests](../../tests/lit-rules.test.ts) separately compare writes with direct assignments in TypeScript. All fields here are writable. Readonly declarations remain a [separate question](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/114).

## Reproduce

Run from the repository root with Node 26.12.1 and pnpm 12.14.0. Keep the same scratch input when comparing builds. The earlier revision used the identical source from #117.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm fixtures:legacy
mkdir -p .test-dist
panel=$(mktemp -d .test-dist/panel.XXXXXX)
mkdir "$panel/src"
cp tests/fixtures/legacy/package.json tests/fixtures/legacy/tsconfig.json "$panel/"
ln -s "$PWD/tests/fixtures/legacy/node_modules" "$panel/node_modules"
cp tests/fixtures/reference/apps/playground/examples/tuple-properties.ts "$panel/src/panel.ts"
node docs/research/2026-12-25-tuple-array-converters-probes/run.mjs "$panel"
cli="$PWD/packages/analyzer-cli/dist/bin.js"
(
  cd "$panel" || exit 1
  node "$cli" --format list --no-color src/panel.ts
  node "$cli" --strict --format list --no-color src/panel.ts
  ./node_modules/.bin/lit-analyzer src/panel.ts --format list --noColor
  ./node_modules/.bin/lit-analyzer src/panel.ts --strict --format list --noColor
)
```
