import {execFileSync} from 'node:child_process';
import {join, sep} from 'node:path';
import {expect, test} from 'vitest';
import {createTestProject} from '../../project-builder.js';
import {prepareMaterialScope} from './cli.js';

test('selecting one counter still exercises the entire unselected Material project', ({
  onTestFinished,
}) => {
  const {root} = createTestProject(onTestFinished);
  const app = prepareMaterialScope(join(root, 'application'));
  function compiler(option: string) {
    return execFileSync(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', app, option],
      {encoding: 'utf8'}
    ).trim();
  }
  const config = JSON.parse(compiler('--showConfig')) as {files: string[]};
  expect(config.files).toHaveLength(29);
  expect(config.files).toEqual(
    expect.arrayContaining([
      './src/counter-element.ts',
      './src/incompatible-type-binding.ts',
      './src/dashboard.ts',
    ])
  );
  // Pin inputs, not an inefficient minimum number of transfers from TS7.
  const files = compiler('--listFilesOnly')
    .split(/\r?\n/)
    .map((file) => file.split(sep).join('/'));
  const material = files.filter((path) => path.includes('/@material/web/'));
  expect(material).toContainEqual(expect.stringMatching(/\/web\/all\.d\.ts$/));
  expect(material.length).toBeGreaterThan(100);
});
