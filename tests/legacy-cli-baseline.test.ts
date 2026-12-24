import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import {tmpdir} from 'node:os';

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {test, type TestContext} from 'vitest';
import {createTestProject} from './project-builder.js';
import {pluginProject, casingProject} from './cli-fixture.js';
import {fileURLToPath} from 'node:url';

const fixtureDirectory = fileURLToPath(
  new URL('fixtures/legacy/', import.meta.url)
);

test('legacy baseline reports an incompatible property binding', () => {
  const result = spawnSync(
    join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
    [
      'src/incompatible-type-binding.ts',
      '--strict',
      '--format',
      'list',
      '--noColor',
    ],
    {cwd: fixtureDirectory, encoding: 'utf8'}
  );
  assert.equal(result.status, 1);
  const output = `${result.stdout}${result.stderr}`;
  assert.match(
    output,
    /6:3\s+error\s+Type '"bad"' is not assignable to 'number'/
  );
  assert.match(output, /1 error, 0 warnings/);
  assert.doesNotMatch(output, /4:46/);
});

test('legacy plugin data, warning policy, inheritance and destinations', (t) => {
  const {cwd, save, code, project} = pluginProject(t);
  const run = (dir: string, status: number, ...args: string[]) => {
    const r = spawnSync(
      join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
      [...args, '--format', 'list', '--noColor'],
      {cwd: join(cwd, dir), encoding: 'utf8'}
    );
    assert.equal(r.status, status, r.stdout + r.stderr);
    return r.stdout;
  };
  save('tsconfig.json', project('error'));
  assert.match(run('.', 1, 'src/a.ts'), /Unknown tag/);
  run('.', 0, 'src/a.ts', '--rules.no-unknown-tag-name', 'off');
  save('base.json', project('error'));
  save('tsconfig.json', {extends: './base.json'});
  run('.', 1, 'src/a.ts');
  run('src', 0, 'a.ts');
  save('tsconfig.json', project('warn'));
  run('.', 0, 'src/a.ts', '--maxWarnings=0', '--quiet');
  run('.', 1, 'src/a.ts', '--maxWarnings=0');
  run(
    '.',
    1,
    'src',
    '--outFile',
    'result.txt',
    '--maxWarnings=0',
    '--failFast'
  );
  assert.match(readFileSync(join(cwd, 'result.txt'), 'utf8'), /1 warning/);
  writeFileSync(
    join(cwd, 'src/a.ts'),
    code.replace('<x-unknown>', '<!-- @ts-ignore --><x-unknown>')
  );
  run('.', 0, 'src/a.ts', '--maxWarnings=0');
});

test('legacy merges global and local choices and folds event case', (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'legacy-data-')));
  t.onTestFinished(() => rmSync(cwd, {recursive: true, force: true}));
  const name = 'tone';
  const dark = {name, values: [{name: 'dark'}]};
  const light = {name, values: [{name: 'light'}]};
  const open = {name};
  const code =
    'declare function html(l:TemplateStringsArray,...values:unknown[]):unknown; html`<button tone="dark" @ready=${()=>{}}></button><button tone="light" @Ready=${()=>{}}></button><button tone="other"></button><div tone="light"></div>`;';
  writeFileSync(join(cwd, 'a.ts'), code);
  for (const [global, local, count] of [
    [dark, light, 2],
    [open, light, 0],
    [dark, open, 1],
  ] as const) {
    const customHtmlData = {
      version: 1.1,
      tags: [{name: 'button', attributes: [local]}],
      globalAttributes: [global],
    };
    const settings = {
      name: 'ts-lit-plugin',
      customHtmlData,
      globalEvents: ['ready'],
      rules: {'no-unknown-event': 'error'},
    };
    writeFileSync(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({compilerOptions: {plugins: [settings]}})
    );
    const result = spawnSync(
      join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
      ['a.ts', '--format', 'list', '--noColor'],
      {cwd, encoding: 'utf8'}
    );
    assert.equal(result.status, count ? 1 : 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout, /Unknown event/);
    if (count) assert.match(result.stdout, new RegExp(count + ' error'));
  }
});

test('legacy CLI preserves custom literal casing in text and expressions', (t) => {
  const {cwd} = casingProject(t, join(fixtureDirectory, 'node_modules'));
  const result = spawnSync(
    join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
    ['choices.ts', '--format', 'list', '--noColor'],
    {cwd, encoding: 'utf8'}
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const lines = [...result.stdout.matchAll(/(\d+):\d+[^\n]*?\berror\b/g)].map(
    (match) => Number(match[1])
  );
  assert.deepEqual(lines, [3, 3, 4, 4], result.stdout);
});

function inlineSvgReport(t: TestContext) {
  const {root, write} = createTestProject(t.onTestFinished);
  write('tsconfig.json', '{"compilerOptions":{"strict":true}}');
  write(
    'shapes.ts',
    [
      'declare function html(l:TemplateStringsArray):unknown;',
      'html`<svg><circel/></svg><x-missing></x-missing>`;',
    ].join('\n')
  );
  const result = spawnSync(
    join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
    ['shapes.ts', '--strict', '--format', 'list', '--noColor'],
    {cwd: root, encoding: 'utf8'}
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Unknown tag <x-missing>/);
  return result.stdout;
}

test('the pinned parser skips inline SVG children but checks sibling tags', (t) => {
  const report = inlineSvgReport(t);
  assert.doesNotMatch(report, /circel/);
  assert.match(report, /1 warning/);
});

test.skip('intentional divergence: TS7 checks inline SVG children (docs/parity.md#bindings-and-templates)', (t) => {
  assert.match(inlineSvgReport(t), /Unknown .*<circel>/);
});
