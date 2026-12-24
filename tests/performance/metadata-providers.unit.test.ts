import assert from 'node:assert/strict';
import {test} from 'vitest';
import {metadataProviders} from './metadata-providers.js';

test('rejects missing and stale provider responses even with unchanged work counts', () => {
  const source = 'appearance="compact" app>';
  const check = metadataProviders(source, 'base.d.ts', 'variant: string', true);
  const documentation = 'Display mode';
  const range = {start: 0, end: 10};
  const hover = {
    range,
    signature: '(attribute) appearance: "compact" | "wide"',
    typeText: '"compact" | "wide"',
    documentation,
  };
  const completion = {
    kind: 'attribute' as const,
    label: 'appearance',
    insertText: 'appearance',
    range: {start: 21, end: 24},
    documentation,
  };
  const definition = {
    originRange: range,
    target: {
      id: 'base.d.ts#Base.variant',
      fileName: 'base.d.ts',
      range: {start: 0, end: 15},
      identifierRange: {start: 0, end: 7},
    },
  };
  check.mixed(hover, [completion], definition);
  assert.throws(() => check.hover(undefined), /hover/);
  assert.throws(() => check.hover({...hover, typeText: 'string'}));
  assert.throws(() => check.mixed(hover, [], definition), /completion/);
  assert.throws(
    () => check.mixed(hover, [completion], undefined),
    /definition/
  );
  assert.throws(() =>
    check.mixed(hover, [completion], {
      ...definition,
      target: {...definition.target, fileName: 'view.ts'},
    })
  );
});
