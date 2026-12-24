import {symlinkSync} from 'node:fs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {TestContext} from 'vitest';
import {createTestProject} from './project-builder.js';

export const fixtureDirectory = fileURLToPath(
  new URL('fixtures/reference/apps/playground/inputs/', import.meta.url)
);

export function pluginProject(t: TestContext) {
  const {root: cwd, write} = createTestProject(t.onTestFinished);
  const save = (path: string, data: unknown) =>
    write(path, JSON.stringify(data));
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
  write('src/a.ts', code);
  write('src/b.ts', code);
  return {cwd, save, code, project};
}

export function customDataProject(
  t: TestContext,
  modules = fileURLToPath(
    new URL('fixtures/reference/node_modules/', import.meta.url)
  )
) {
  const {root: cwd, write} = createTestProject(t.onTestFinished);
  symlinkSync(modules, join(cwd, 'node_modules'), 'dir');
  write('package.json', '{"type":"module"}');
  const cli = fileURLToPath(
    new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
  );
  function configure(globalAttributes: object[]) {
    const customHtmlData = {version: 1.1, globalAttributes};
    const plugins = ['ts-lit-plugin', 'ts7-lit-analyzer'].map((name) => ({
      name,
      customHtmlData,
    }));
    write(
      'tsconfig.json',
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
  return {cwd, configure, run, write};
}

export function casingProject(t: TestContext, modules?: string) {
  const {cwd, configure, run, write} = customDataProject(t, modules);
  configure([{name: 'tone', values: [{name: 'dark'}]}]);
  const buttons = ['dark', 'Dark', 'other'].map(
    (value) =>
      '<button tone="' +
      value +
      '"></button><button tone=${"' +
      value +
      '"}></button>'
  );
  write(
    'choices.ts',
    "import {html} from 'lit';\nhtml`" + buttons.join('\n') + '`;'
  );
  return {cwd, run};
}
