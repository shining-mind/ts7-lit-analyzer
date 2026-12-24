# Search

Open [Filters](src/filters.ts) and [Results](src/results.ts) together after the [editor setup](../../../../../README.md#real-vs-code-runs). The two invalid bindings keep the diagnostic ranges observable across project changes.

The project includes only `src/`. Add `import '../optional/price-filter.js';` to Filters and complete `<x-price-` in the template. The new `x-price-filter` registration should disappear after removing the import. The other optional components cover brand, category, rating, availability and delivery filters. Each module adds one tag and has the same dependency shape so the [repeated import check](../../../../../../docs/editor-acceptance.md) can compare independent additions.
