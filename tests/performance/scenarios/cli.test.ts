import {execFileSync} from 'node:child_process';
import {join, sep} from 'node:path';
import {expect, test} from 'vitest';
import {createTestProject} from '../../project-builder.js';
import {
  prepareExplicitScope,
  prepareMaterialScope,
  scopeSources,
} from './cli.js';

function compiler(app: string, option: string) {
  return execFileSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '-p', app, option],
    {encoding: 'utf8'}
  ).trim();
}

for (const [name, source] of Object.entries({
  minimal: undefined,
  ...scopeSources,
})) {
  test(
    'checks the ' + name + ' CLI project with the real compiler',
    ({onTestFinished}) => {
      const {root} = createTestProject(onTestFinished);
      const project = prepareExplicitScope(root, source);
      const config = JSON.parse(compiler(project, '--showConfig')) as {
        files: string[];
      };
      expect(config.files).toHaveLength(source ? 3 : 2);
      // Unlike --listFilesOnly this also rejects an unresolved or invalid type import.
      const files = compiler(project, '--listFiles')
        .split(/\r?\n/)
        .map((file) => file.split(sep).join('/'));
      if (source)
        expect(files).toContainEqual(
          expect.stringMatching(/\/unselected\.ts$/)
        );
      if (name === 'typescript')
        expect(files).toContainEqual(
          expect.stringMatching(/\/typescript\/dist\/api\/async\/api\.d\.ts$/)
        );
    }
  );
}

test('selecting one counter still exercises the entire unselected Material project', ({
  onTestFinished,
}) => {
  const {root} = createTestProject(onTestFinished);
  const app = prepareMaterialScope(join(root, 'application'));
  const config = JSON.parse(compiler(app, '--showConfig')) as {files: string[]};
  expect(config.files).toHaveLength(29);
  expect(config.files).toEqual(
    expect.arrayContaining([
      './src/counter-element.ts',
      './src/incompatible-type-binding.ts',
      './src/dashboard.ts',
    ])
  );
  // Pin inputs, not an inefficient minimum number of transfers from TS7.
  const files = compiler(app, '--listFilesOnly')
    .split(/\r?\n/)
    .map((file) => file.split(sep).join('/'));
  const material = files.filter((path) => path.includes('/@material/web/'));
  expect(material).toContainEqual(expect.stringMatching(/\/web\/all\.d\.ts$/));
  expect(material.length).toBeGreaterThan(100);
});
