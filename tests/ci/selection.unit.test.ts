import {expect, test} from 'vitest';
import {registry} from '../performance/registry.js';
import {measurementGroups, pullRequestSelection} from './selection.js';

const names = registry.map((item) => item.name);
const mandatory = [
  'cli-reference',
  'cli-catalog',
  'cli-batch',
  'editor-catalog',
  'editor-typing',
];
function selected(...paths: string[]) {
  return pullRequestSelection(paths)
    .filter((item) => item.selected)
    .map((item) => item.name);
}

test('full PR checks cover both products and the large CLI graph even with no affected scenarios', () => {
  expect(selected()).toEqual(mandatory);
  expect(selected('README.md', 'tests/fixtures/legacy/index.ts')).toEqual(
    mandatory
  );
  expect(selected('pnpm-workspace.yaml')).toEqual(names);
  expect(selected('packages/cem-analyzer-ts7/src/index.ts')).toEqual(names);
  expect(selected('packages/analyzer-core/src/index.ts')).toEqual(names);
  expect(names).not.toContain('legacy-cli-compare');
});

test.each([
  ['cli', 'analyzer-cli'],
  ['editor', 'vscode-extension'],
])(
  'the %s selection retains both reasons without duplicates',
  (product, folder) => {
    const path = 'packages/' + folder + '/src/index.ts';
    const items = pullRequestSelection([path, path]);
    expect(selected(path)).toEqual(
      registry
        .filter(
          (item) => mandatory.includes(item.name) || item.product === product
        )
        .map((item) => item.name)
    );
    for (const item of items) {
      expect(item.reason.length).toBeGreaterThan(0);
      if (item.product === product && mandatory.includes(item.name)) {
        expect(item.reason).toContain('Required');
        expect(item.reason).toContain(path);
      }
    }
  }
);

test.each([
  'README.md',
  'packages/analyzer-cli/src/index.ts',
  'packages/vscode-extension/src/provider.ts',
  'pnpm-lock.yaml',
])(
  'partition %s after selection with no lost or repeated scenarios',
  (path) => {
    const input = pullRequestSelection([path]);
    const groups = measurementGroups(input);
    const names = groups.map((group) =>
      group.filter((item) => item.selected).map((item) => item.name)
    );
    expect(groups.length).toBeLessThanOrEqual(4);
    expect(names.flat().sort()).toEqual(selected(path).sort());
    expect(measurementGroups(input)).toEqual(groups);
    for (const group of names) {
      expect(group.some((name) => mandatory.includes(name))).toBe(true);
      expect(group).toEqual(
        selected(path).filter((name) => group.includes(name))
      );
    }
  }
);

test('the PR matrix grows with affected work and retains unfamiliar scenarios', () => {
  const narrow = pullRequestSelection(['packages/analyzer-cli/src/index.ts']);
  const full = pullRequestSelection(['pnpm-lock.yaml']);
  expect(measurementGroups(narrow).length).toBeLessThan(
    measurementGroups(full).length
  );
  expect(measurementGroups(full)).toHaveLength(4);
  const extra = {...full[0], name: 'new-scenario', selected: true};
  const groups = measurementGroups([...full, extra]);
  expect(
    groups.flat().filter((item) => item.selected && item.name === extra.name)
  ).toHaveLength(1);
  expect(() => measurementGroups([])).toThrow('Empty');
});
