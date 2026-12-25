# analyzer-core

`@ts7-lit-analyzer/analyzer-core` checks Lit templates for the CLI and VS Code. It builds a component registry with `cem-analyzer-ts7` and uses the TypeScript 7 checker to compare binding values with their targets in the same project and snapshot.

## Analyze a file

From the repository root, [build the workspace](../../README.md#build-from-source) and install the counter fixture's dependencies.

```sh
pnpm fixtures:reference
```

Run this example as an ES module from `packages/analyzer-core`. The [fixture](../../tests/fixtures/reference/apps/playground/inputs/src/incompatible-type-binding.ts) passes a number to `.count` in the first template and a string in the second.

```ts
import {resolve} from 'node:path';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '@ts7-lit-analyzer/analyzer-core';

const registry = await createRegistrySession({
  mode: 'consumer',
  currentDirectory: resolve(
    '../../tests/fixtures/reference/apps/playground/inputs'
  ),
  configFileName: 'tsconfig.json',
  eagerness: 'lazy',
});

try {
  const templates = createTemplateAnalysisSession(registry);
  const result = await templates.analyzeFile(
    'src/incompatible-type-binding.ts'
  );

  console.log(result.diagnostics);
  console.log(result.issues);
} finally {
  await registry.dispose();
}
```

Expect one `no-incompatible-type-binding` error on the second `count` and an empty `issues` array. Always check both lists. `diagnostics` contains rule violations, while `issues` identifies checks the analyzer could not complete.

## Work with a project

Keep one registry per TypeScript project. Reuse it across requests and dispose of it after the last operation. Pass `{signal}` to `analyzeFile` or `analyzeFiles` to cancel a request. Native calls already in progress can still finish.

| Task                                     | API                                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check several files together             | `templates.analyzeFiles(fileNames)` checks the batch against one registry generation and returns results in input order.                                  |
| Analyze unsaved edits                    | Pass the changed files to `registry.update(overlays)` before analysis. Call `registry.removeOverlays(fileNames)` to return to disk or configured content. |
| Query markup                             | `templates.complete`, `templates.hover` and `templates.definition` take a file name and a UTF-16 offset in the original source.                           |
| Connect to an existing TypeScript server | Use `connectToServer(pipe)` from `@ts7-lit-analyzer/analyzer-core/server`. The host synchronizes files and routes requests to projects.                   |

A lazy registry loads component details on demand. This can advance the registry generation even within one snapshot. Refresh stale results before reusing them. See the [component registry guide](../../docs/component-registry.md) for lookup and snapshot ownership.

### Reading markup documents

`result.documents` contains both HTML templates and [Lit SVG fragments](../../docs/svg.md). A fragment has `document.svgFragment === true`. An inline `<svg>` stays in its enclosing HTML document.

For individual elements and bindings, check `namespace === 'svg'`. The document flag alone cannot distinguish an SVG `<a>` from an HTML `<a>` inside `<foreignObject>`. The core resolves the two anchors against separate DOM types in the same project snapshot.

### Projecting edits

Choose a document from `result.documents` (HTML and SVG) or `result.cssDocuments` (CSS and SCSS). Call `templates.projectEdits(result, document, edits)` on the same session to map virtual edits back to source. Each edit uses a half-open UTF-16 range in the virtual document.

Keep edits within exact static text. Expressions, escaped characters and names projected from Lit literals are protected. On success, check the source version before applying the returned edits. On failure, inspect `reason` and discard the batch. If the result is stale, analyze the file again.

## Rule policy

Pass options as the second argument to `createTemplateAnalysisSession`. The session reads them once at creation. Hosts can use `@ts7-lit-analyzer/analyzer-core/project-settings` to read the shared profile from `tsconfig.json`. Its `ruleLevel(id, input)` validator accepts project values. Hosts that used the optional third argument must [convert command-line arguments before validation](../../docs/cli-migration.md#update-a-host-using-rulelevel).

| Option                                                    | Effect                                                                                                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strict`                                                  | Selects the [strict rule profile](../../docs/parity.md#rule-matrix) when true. The default profile applies otherwise.                                                 |
| `rules`                                                   | Overrides individual levels with `off`, `warn` or `error`. Unknown IDs and invalid levels fail at creation.                                                           |
| `htmlTemplateTags`, `cssTemplateTags`, `scssTemplateTags` | Recognize additional tags by exact spelling, including dotted names. Assign each name to one language only.                                                           |
| `htmlData`                                                | Adds attributes, values and events globally or by tag. Custom values and event names are case-sensitive. This data cannot establish component types or registrations. |

To suppress diagnostics for one element and its HTML descendants, put `<!-- @ts-ignore -->` before it in the same sibling list. Whitespace and comments can intervene. Nested templates, declaration checks and coverage issues remain independent.

## Adding a rule

1. Create `rule.ts` and `rule.test.ts` in `src/template/rules/<rule-id>/`. The [slot rule](src/template/rules/no-unknown-slot/rule.ts) shows how to request metadata for lazy discovery.
2. Use `defineRule` to set `id`, `defaults`, `strict` and any required metadata. Keep shared facts in `src/template/semantics/` and the decision, message and original UTF-16 range in the rule. Include the document with template findings so suppression works.
3. Register the rule in [builtins.ts](src/template/rules/builtins.ts). Add its ID to the [project settings table](src/project-settings/index.ts) with its legacy alias or `undefined`.

Use `create` for independent visitors. Keep mutable state inside this factory so each file and snapshot gets fresh state. A `binding` visitor sees the original part, `write` runs after structural checks and `value` receives shared facts from the current checker.

For checks that compete for a single diagnostic, use `syntax`, `directive` or `attribute`. Return a finding or `undefined` synchronously. The first match in registration order wins even when its level is `off`. Test that disabling the winning rule suppresses its message without triggering a fallback.

### Test a rule

Write one case per entry. The test helper runs each case in a fresh project with only that rule enabled, once in eager mode and once in lazy mode.

```ts
import {markup, testRule} from '../../../../test/rule-fixture.js';

testRule('no-expressionless-property-binding', {
  valid: [markup('<input .value=${"ok"}>')],
  invalid: [
    {
      code: markup('<input .[|value|]="text">'),
      message: "Binding 'value' requires an expression.",
    },
  ],
});
```

In each invalid case, use TypeScript FourSlash-style markers `[|...|]` around the exact range of one expected diagnostic. Here the range covers `value` and excludes the dot. Valid cases have no markers and must produce no diagnostics.

From the repository root, run `pnpm --filter @ts7-lit-analyzer/analyzer-core test:integration src/template/rules/` to prepare the fixture and run all rule examples. Put precedence, suppression and multiple findings in the [integration tests](../../tests/lit-rules.test.ts) and run them with `pnpm test:integration`.
