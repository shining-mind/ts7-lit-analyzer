import assert from 'node:assert/strict';
import type {
  MarkupCompletion,
  MarkupDefinition,
  MarkupHover,
} from '../../packages/analyzer-core/dist/index.js';

export function metadataProviders(
  source: string,
  declaration: string,
  base: string,
  manifest: boolean
) {
  const start = source.indexOf('appearance=');
  const prefix = source.indexOf(' app>') + 1;
  assert.ok(start >= 0 && prefix > start);
  const range = {start, end: start + 'appearance'.length};
  const position = prefix + 'app'.length;
  const docs = manifest ? 'Display mode' : undefined;

  function hover(result: MarkupHover | undefined) {
    assert.ok(result, 'Missing inherited attribute hover');
    assert.deepEqual(result.range, range);
    assert.equal(result.typeText, '"compact" | "wide"');
    assert.equal(result.documentation, docs);
  }
  function mixed(
    result: MarkupHover | undefined,
    items: readonly MarkupCompletion[],
    link: MarkupDefinition | undefined
  ) {
    hover(result);
    const item = items.find((entry) => entry.label === 'appearance');
    assert.ok(item, 'Missing inherited attribute completion');
    assert.equal(item.kind, 'attribute');
    assert.equal(item.insertText, 'appearance');
    assert.equal(item.documentation, docs);
    assert.deepEqual(item.range, {start: prefix, end: position});
    assert.ok(link, 'Missing inherited attribute definition');
    assert.deepEqual(link.originRange, range);
    assert.equal(link.target.fileName, declaration);
    const identifier = link.target.identifierRange;
    assert.ok(identifier);
    assert.equal(base.slice(identifier.start, identifier.end), 'variant');
  }
  return {cursor: start + 1, position, hover, mixed};
}
