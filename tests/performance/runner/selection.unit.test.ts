import {expect, test} from 'vitest';
import {registry} from '../registry.js';
import {select} from './selection.js';

function affected(...changed: string[]) {
  const items = select({names: [], changed});
  expect(items.every((item) => item.reason.length > 0)).toBe(true);
  return items.filter((item) => item.selected).map((item) => item.name);
}

test('the registry preserves focused and optional workloads without historical dependencies', () => {
  const names = registry.map((item) => item.name);
  expect(new Set(names).size).toBe(names.length);
  expect(
    select({names: []})
      .filter((item) => item.selected)
      .map((item) => item.name)
  ).toEqual([
    'template',
    'edit',
    'eager',
    'checker',
    'lazy',
    'large',
    'large-edit',
    'large-member',
    'parser',
  ]);
  expect(affected('unknown.config')).toEqual(names);
  expect(names).toEqual(
    expect.arrayContaining([
      'cli-batch',
      'editor-batch',
      'editor-consumers',
      'editor-navigation',
      'metadata',
      'memory-sustained',
    ])
  );
  expect(names).not.toContain('legacy-cli-compare');
  expect(affected('tests/performance/legacy-cli-compare.ts')).toEqual([]);
  expect(
    affected('README.md', 'docs/setup.md', 'tests/fixtures/legacy/index.ts')
  ).toEqual([]);
});

test('direct product and shared changes reach their downstream workloads', () => {
  for (const path of ['analyzer-core', 'cem-analyzer-ts7']) {
    expect(affected('packages/' + path + '/src/index.ts')).toEqual(
      registry.map((item) => item.name)
    );
  }
  expect(affected('packages/analyzer-cli/src/format.ts')).toEqual(
    registry.filter((item) => item.product === 'cli').map((item) => item.name)
  );
  const editor = affected('packages/vscode-extension/src/host/scheduler.ts');
  expect(editor).toContain('editor-typing');
  expect(editor).toContain('editor-discovery');
  expect(editor).toContain('editor-catalog');
  expect(editor).not.toContain('cli-catalog');
});

test('explicit selection rejects unknown names and ambiguous combinations', () => {
  expect(
    select({names: ['cli-catalog', 'cli-catalog']}).filter(
      (item) => item.selected
    )
  ).toHaveLength(1);
  expect(() => select({names: ['missing']})).toThrow('Unknown scenario');
  expect(() => select({names: ['cli'], changed: []})).toThrow('separately');
  expect(() => select({names: [], all: true, changed: []})).toThrow(
    'separately'
  );
});
