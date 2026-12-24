# Formatting and linting

Prettier handles layout, Oxlint checks the rules listed below and TypeScript checks types separately. The [contributor guide](../CONTRIBUTING.md#tests-and-validation) lists the commands for all three checks.

## Upstream baseline

The project follows Lit's Prettier and ESLint configuration at revision `b17fb14470c69a68205c10b69451883da07f4dde`. The workspace pins tool versions in [package.json](../package.json).

## Prettier

[Prettier](../.prettierrc.json) uses single quotes, no spaces inside braces and ES5-compatible trailing commas. The [ignore list](../.prettierignore) follows this repository's directory layout.

Prettier preserves a blank line between logical steps. Oxlint leaves that spacing to the author.

## Oxlint mapping

[Oxlint](../.oxlintrc.json) uses the TypeScript and import plugins. The correctness category runs at error level. Explicit rules cover parts of Lit's ESLint and TypeScript recommendations.

| Area             | Local policy                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Imports          | Require extensions on relative paths. Package imports are exempt.                                                        |
| TypeScript       | Report explicit `any` as an error except in `*_test.ts`. Files ending in `.test.ts` still use the rule.                  |
| Unused variables | Warn on unused variables. Ignore unused arguments whose names start with `_`.                                            |
| Constructors     | Enforce `consistent-generic-constructors`.                                                                               |
| Other errors     | Enable `no-array-constructor`, `ban-ts-comment`, `no-namespace`, `no-unnecessary-type-constraint` and `no-var-requires`. |
| Disabled rules   | `no-prototype-builtins`, `ban-types`, `explicit-module-boundary-types`, `no-empty-function` and `no-non-null-assertion`. |
| Globals          | Enable browser and ES2020 globals. Add Node globals for `tests/**/*.mjs`, `tests/**/*.ts` and `packages/**/*.ts`.        |

## Known differences and gaps

- Focused tests and undeclared dependencies can pass lint because `no-only-tests/no-only-tests` and `import/no-extraneous-dependencies` are absent.
- Oxlint maintains its own correctness rules. Their coverage and behavior can differ from ESLint and TypeScript ESLint. JavaScript and TypeScript share the same local rules except for explicit overrides.
- Type-aware Oxlint rules and `oxlint-tsgolint` remain disabled.

### Reference fixture exceptions

Catalog A/B and Search results use bare tagged templates to preserve exact diagnostic coordinates. Oxlint allows unused expressions only in those three files. The thumbnail completion example keeps a constant branch for its nested template. The declaration mixin reproduces the TypeScript constructor signature with `any[]`. Each exception is scoped to the corresponding file in the [configuration](../.oxlintrc.json). Prettier leaves the position-sensitive editor examples in the [Playground](../tests/fixtures/reference/apps/playground/) and the supporting packages listed in [.prettierignore](../.prettierignore) unchanged.
