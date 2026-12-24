import {expect, test} from 'vitest';
import {classify} from './scope.js';

function modified(path: string) {
  return ':100644 100644 1234567 abcdef0 M\0' + path + '\0';
}

test('recognized documentation uses formatting alone', () => {
  expect(
    classify(
      [
        'README.md',
        'CONTRIBUTING.md',
        'CODE_OF_CONDUCT.md',
        'AGENTS.md',
        'docs/research/with spaces.md',
        '.agents/docs/tooling.md',
        'packages/analyzer-core/README.md',
        'tests/README.md',
      ]
        .map(modified)
        .join('')
    )
  ).toBe('docs');
});

test.each([
  'openspec/changes/new-change/.openspec.yaml',
  'openspec/changes/archive/old-change/.openspec.yaml',
  'openspec/changes/new-change/design.md',
  'openspec/specs/continuous-integration/spec.md',
])('validate %s with or without documentation', (path) => {
  expect(classify(modified(path))).toBe('openspec');
  expect(classify(modified(path) + modified('README.md'))).toBe('openspec');
});

test.each([
  'packages/analyzer-cli/src/main.ts',
  'tests/fixtures/reference/README.md',
  'docs/probes/example.mjs',
  'openspec/changes/probes/run.mjs',
  'openspec/config.yaml',
  'openspec/changes/example/other.yaml',
  '.github/workflows/checks.yml',
  'pnpm-lock.yaml',
  'package.json',
  'unknown.md',
  'other/README.md',
])('run all checks when a mixed diff contains %s', (path) => {
  expect(
    classify(
      modified('README.md') + modified(path) + modified('openspec/spec.md')
    )
  ).toBe('full');
});

test('both sides of a rename must qualify, even with embedded newlines', () => {
  const remove = (path: string) =>
    ':100644 000000 abcdef0 0000000 D\0' + path + '\0';
  const add = (path: string) =>
    ':000000 100644 0000000 abcdef0 A\0' + path + '\0';
  expect(classify(remove('src/old.ts') + add('docs/new.md'))).toBe('full');
  expect(classify(remove('docs/old.md') + add('src/new.ts'))).toBe('full');
  expect(classify(remove('openspec/old.md') + add('docs/a\nb.md'))).toBe(
    'openspec'
  );
});

test('empty, truncated, executable, symlink and submodule changes never reduce checks', () => {
  for (const diff of [
    '',
    modified('README.md').slice(0, -1),
    'broken\0README.md\0',
    ...['100755', '120000', '160000'].map((mode) =>
      modified('README.md').replaceAll('100644', mode)
    ),
  ]) {
    expect(classify(diff)).toBe('full');
  }
});
