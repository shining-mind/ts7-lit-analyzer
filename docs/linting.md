# Formatting and linting

Run these checks from the repository root. Each checks a different part of a change.

| Command             | Purpose                                     |
| ------------------- | ------------------------------------------- |
| `pnpm format:check` | Check formatting without changing files.    |
| `pnpm lint`         | Run Oxlint on JavaScript and TypeScript.    |
| `pnpm typecheck`    | Check types across the workspace and tests. |

To format selected files, run `pnpm exec prettier --write <paths>`. Use `pnpm format` to rewrite the whole workspace.

## Upstream baseline

The project follows Lit's Prettier and ESLint configuration at revision `b17fb14470c69a68205c10b69451883da07f4dde`. The workspace pins tool versions in [package.json](../package.json). Recheck the mapping below when updating Oxlint or the Lit baseline.

## Prettier

[Prettier](../.prettierrc.json) uses single quotes, no spaces inside braces and ES5-compatible trailing commas. The [ignore list](../.prettierignore) follows this repository's directory layout.

Separate logical steps with blank lines as described in the [source guidelines](../.agents/docs/develop.md). Prettier preserves this spacing and Oxlint leaves it to the author.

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
| Globals          | Enable browser and ES2020 globals. Add Node globals for `tests/**/*.mjs` and `packages/**/*.ts`.                         |

## Known differences and gaps

- Check for focused tests and undeclared dependencies during review. The current setup does not enforce `no-only-tests/no-only-tests` or `import/no-extraneous-dependencies`.
- Oxlint maintains its own correctness rules. Their coverage and behavior can differ from ESLint and TypeScript ESLint. JavaScript and TypeScript share the same local rules except for explicit overrides.
- Type-aware Oxlint rules and `oxlint-tsgolint` remain disabled. Run `pnpm typecheck` separately.
