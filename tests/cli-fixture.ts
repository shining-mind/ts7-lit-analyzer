import {
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  realpathSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {TestContext} from 'vitest';

export const fixtureDirectory = fileURLToPath(
  new URL('fixtures/legacy/', import.meta.url)
);

export function pluginProject(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'plugin-command-')));
  t.onTestFinished(() => rmSync(cwd, {recursive: true, force: true}));
  mkdirSync(join(cwd, 'src'));
  const save = (path: string, data: unknown) =>
    writeFileSync(join(cwd, path), JSON.stringify(data));
  const project = (level: string) => ({
    compilerOptions: {
      plugins: [
        {name: 'ts-lit-plugin', rules: {'no-unknown-tag-name': level}},
        {
          name: 'ts7-lit-analyzer',
          htmlTemplateTags: ['html'],
          rules: {'no-unknown-tag-name': level},
        },
      ],
    },
  });
  const code =
    'declare function html(l:TemplateStringsArray):unknown; html`<x-unknown></x-unknown>`;';
  writeFileSync(join(cwd, 'src/a.ts'), code);
  writeFileSync(join(cwd, 'src/b.ts'), code);
  return {cwd, save, code, project};
}

export function customDataProject(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'lit-choices-')));
  t.onTestFinished(() => rmSync(cwd, {recursive: true, force: true}));
  symlinkSync(
    join(fixtureDirectory, 'node_modules'),
    join(cwd, 'node_modules'),
    'dir'
  );
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
  const cli = fileURLToPath(
    new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
  );
  function configure(globalAttributes: object[]) {
    const customHtmlData = {version: 1.1, globalAttributes};
    const plugins = ['ts-lit-plugin', 'ts7-lit-analyzer'].map((name) => ({
      name,
      customHtmlData,
    }));
    writeFileSync(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({compilerOptions: {module: 'NodeNext', plugins}})
    );
  }
  function run(file: string, ...args: string[]) {
    const result = spawnSync(
      process.execPath,
      [cli, file, '--format', 'list', '--no-color', ...args],
      {cwd, encoding: 'utf8'}
    );
    assert.equal(result.stderr, '');
    return result;
  }
  return {cwd, configure, run};
}

export function casingProject(t: TestContext) {
  const {cwd, configure, run} = customDataProject(t);
  configure([{name: 'tone', values: [{name: 'dark'}]}]);
  const buttons = ['dark', 'Dark', 'other'].map(
    (value) =>
      '<button tone="' +
      value +
      '"></button><button tone=${"' +
      value +
      '"}></button>'
  );
  writeFileSync(
    join(cwd, 'choices.ts'),
    "import {html} from 'lit';\nhtml`" + buttons.join('\n') + '`;'
  );
  return {cwd, run};
}
