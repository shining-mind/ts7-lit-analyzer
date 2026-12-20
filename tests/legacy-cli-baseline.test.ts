import {
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {API} from 'typescript/async';

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test, type TestContext} from 'node:test';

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

test('built TS7 CLI reports the core span for the real Lit fixture', async () => {
  const {createRegistrySession, createTemplateAnalysisSession} =
    await import('../packages/analyzer-core/dist/index.js');
  const input = 'src/incompatible-type-binding.ts';
  const file = join(fixtureDirectory, input);
  const registry = await createRegistrySession({
    mode: 'consumer',
    currentDirectory: fixtureDirectory,
    configFileName: join(fixtureDirectory, 'tsconfig.json'),
  });

  try {
    const result =
      await createTemplateAnalysisSession(registry).analyzeFile(file);
    assert.deepEqual(result.issues, []);
    assert.equal(result.diagnostics.length, 1);
    const diagnostic = result.diagnostics[0]!;
    const text = await readFile(file, 'utf8');
    assert.equal(
      text.slice(diagnostic.range.start, diagnostic.range.end),
      'count'
    );
    const lineStart = text.indexOf('  .count=');
    assert.deepEqual(diagnostic.range, {
      start: lineStart + 3,
      end: lineStart + 8,
    });
    const bin = fileURLToPath(
      new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
    );
    for (const format of ['code', 'list', 'markdown']) {
      const cli = spawnSync(
        process.execPath,
        [bin, input, '--format', format, '--no-color'],
        {cwd: fixtureDirectory, encoding: 'utf8', timeout: 30000}
      );
      assert.ifError(cli.error);
      assert.equal(cli.status, 1, cli.stderr);
      assert.equal(cli.stderr, '');
      if (format === 'code') {
        assert.match(cli.stdout, /\n  \.count=.*\n   \^{5}\n/);
      }
      assert.ok(cli.stdout.includes(input));
      assert.ok(cli.stdout.includes(diagnostic.source));
      assert.ok(cli.stdout.includes(diagnostic.message));
      assert.match(cli.stdout, /6:4–6:9/);
      assert.doesNotMatch(cli.stdout, /4:\d+/);
      assert.match(cli.stdout, /Checked 1 file\. 1 error/);
    }
  } finally {
    await registry.dispose();
  }
});
test('legacy plugin data, warning policy, inheritance and destinations', (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'legacy-command-')));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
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
  const cli = fileURLToPath(
    new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
  );
  const ts7 = (dir: string, status: number, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: join(cwd, dir),
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    return result.stdout;
  };
  const code =
    'declare function html(l:TemplateStringsArray):unknown; html`<x-unknown></x-unknown>`;';
  writeFileSync(join(cwd, 'src/a.ts'), code);
  writeFileSync(join(cwd, 'src/b.ts'), code);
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
  ts7('.', 1, 'src/a.ts');
  ts7('.', 0, 'src/a.ts', '--rules.no-unknown-tag-name', 'off');
  save('base.json', project('error'));
  save('tsconfig.json', {extends: './base.json'});
  run('.', 1, 'src/a.ts');
  run('src', 0, 'a.ts');
  ts7('src', 1, 'a.ts');
  save('tsconfig.json', project('warn'));
  run('.', 0, 'src/a.ts', '--maxWarnings=0', '--quiet');
  run('.', 1, 'src/a.ts', '--maxWarnings=0');
  ts7('.', 1, 'src/a.ts', '--max-warnings', '0', '--quiet');
  ts7('.', 1, 'src/a.ts', '--max-warnings', '0');
  ts7(
    '.',
    1,
    '--max-warnings',
    '0',
    '--fail-on-incomplete',
    '--fail-fast',
    '--out-file',
    'report.txt',
    'src'
  );
  assert.match(
    readFileSync(join(cwd, 'report.txt'), 'utf8'),
    /Checked 1 of 2.*1 warning/
  );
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
  ts7('.', 0, 'src/a.ts', '--max-warnings=0');
  ts7(
    '.',
    0,
    '--strict',
    '--rules.no-unknown-tag-name',
    'off',
    '--format',
    'list',
    'src'
  );
});

test('native plugin options keep extra keys only in the declaring JSON', async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ts7-config-')));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const file = join(cwd, 'tsconfig.json');
  const shared = join(cwd, 'node_modules', 'shared');
  mkdirSync(shared, {recursive: true});
  writeFileSync(join(cwd, 'check.ts'), 'export {};');
  const name = 'ts7-lit-analyzer';
  const base = join(shared, 'tsconfig.json');
  writeFileSync(
    base,
    JSON.stringify({
      compilerOptions: {
        plugins: [{name, strict: true, customHtmlData: './names.json'}],
      },
    })
  );
  writeFileSync(file, JSON.stringify({extends: 'shared'}));
  const api = new API({cwd, runExternalCode: false});
  try {
    const conf = await api.parseConfigFile(file);
    assert.deepEqual(conf.options.plugins, [{name}]);
    assert.deepEqual(conf.raw, {extends: 'shared'});
    assert.deepEqual(
      (await api.readConfigFile(base)).config,
      JSON.parse(readFileSync(base, 'utf8'))
    );
    assert.equal(
      spawnSync(
        process.execPath,
        [join(process.cwd(), 'node_modules/typescript/bin/tsc'), '--noEmit'],
        {cwd}
      ).status,
      0
    );
    const child = join(cwd, 'child.json');
    writeFileSync(
      child,
      JSON.stringify({extends: 'shared', compilerOptions: {plugins: []}})
    );
    assert.equal(
      (await api.parseConfigFile(child)).options.plugins?.length ?? 0,
      0
    );
  } finally {
    await api.close();
  }
});
test('legacy merges global and local choices and folds event case', (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'legacy-data-')));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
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

function customDataProject(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'lit-choices-')));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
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

test('both CLIs preserve custom literal casing in text and expressions', (t) => {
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
  const legacy = spawnSync(
    join(fixtureDirectory, 'node_modules/.bin/lit-analyzer'),
    ['choices.ts', '--format', 'list', '--noColor'],
    {cwd, encoding: 'utf8'}
  );
  const current = run('choices.ts');
  for (const result of [legacy, current]) {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    const lines = [...result.stdout.matchAll(/(\d+):\d+[^\n]*?\berror\b/g)].map(
      (match) => Number(match[1])
    );
    assert.deepEqual(lines, [3, 3, 4, 4], result.stdout);
  }
});

test('custom choices preserve incomplete coverage under CLI enforcement', (t) => {
  const {cwd, configure, run} = customDataProject(t);
  writeFileSync(
    join(cwd, 'component.ts'),
    "import {LitElement,html} from 'lit';\n" +
      'declare const options: object; export class Box extends LitElement {static properties={mode:options};mode="";}customElements.define("x-box",Box);' +
      'html`<x-box mode="dark"></x-box>`;'
  );
  for (const attributes of [
    [],
    [{name: 'mode', values: [{name: 'dark'}]}],
    [{name: 'mode', valueSet: 'v'}],
  ]) {
    configure(attributes);
    for (const enforce of [false, true]) {
      const result = run(
        'component.ts',
        ...(enforce ? ['--fail-on-incomplete'] : [])
      );
      assert.equal(result.status, enforce ? 1 : 0, result.stdout);
      assert.match(result.stdout, /unknown-template-member/);
      assert.match(result.stdout, /Incomplete coverage — 1 issue/);
      assert.match(result.stdout, /Checked 1 file. 0 errors\./);
    }
  }
});

test('configured CLI matches direct core for finite values and opaque alternatives', async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cli-finite-')));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  symlinkSync(
    join(fixtureDirectory, 'node_modules'),
    join(cwd, 'node_modules'),
    'dir'
  );
  const {createRegistrySession, createTemplateAnalysisSession} =
    await import('../packages/analyzer-core/dist/index.js');
  const {renderReport} =
    await import('../packages/analyzer-cli/dist/report.js');
  const CLI = fileURLToPath(
    new URL('../packages/analyzer-cli/dist/bin.js', import.meta.url)
  );
  const config = join(cwd, 'tsconfig.json');
  const choices = ['dark', 'light'];
  const values = choices.map((name) => ({name}));
  const settings = {
    name: 'ts7-lit-analyzer',
    customHtmlData: [
      './names.json',
      {
        version: 1.1,
        globalAttributes: [{name: 'tone', values}, {name: 'onready'}],
      },
    ],
  };
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
  writeFileSync(
    join(cwd, 'names.json'),
    '{"version":1,"tags":[{"name":"x-known"}]}'
  );
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {module: 'NodeNext', strict: true, plugins: [settings]},
    })
  );
  const matrix = [
    ['"dark"|"light"', 0, 0],
    ['string', 1, 0],
    ['"dark"|"other"', 1, 0],
    ['DirectiveResult', 0, 1],
    ['"other"|DirectiveResult', 1, 1],
  ] as const;
  for (const [type] of matrix) {
    const code =
      "import {html} from 'lit';import type {DirectiveResult} from 'lit/directive.js';\r\ndeclare const value:" +
      type +
      ';\r\nhtml`🙂<button tone=${value}></button>`;';
    writeFileSync(
      join(cwd, matrix.findIndex((row) => row[0] === type) + '.ts'),
      code
    );
  }
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    currentDirectory: cwd,
    configFileName: config,
  });
  t.after(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, {
    htmlData: [{attributes: [{name: 'tone', values: choices}]}],
  });
  for (const [index, [, errors, incomplete]] of matrix.entries()) {
    const input = index + '.ts';
    const direct = await session.analyzeFile(join(cwd, input));
    assert.deepEqual(
      direct.diagnostics.map((item) => item.source),
      Array(errors).fill('no-incompatible-type-binding')
    );
    assert.deepEqual(
      direct.issues.map((item) => item.code),
      Array(incomplete).fill('unsupported-lit-binding-value')
    );
    const report = {
      fileCount: 1,
      diagnostics: [...direct.diagnostics],
      issues: [...direct.issues],
    };
    const expected = await renderReport(report, cwd, {
      format: 'list',
      color: false,
    });
    for (const fail of [false, true]) {
      const result = spawnSync(
        process.execPath,
        [
          CLI,
          input,
          '--no-color',
          '--format',
          'list',
          ...(fail ? ['--fail-on-incomplete'] : []),
        ],
        {cwd, encoding: 'utf8'}
      );
      assert.equal(
        result.status,
        errors || (fail && incomplete) ? 1 : 0,
        result.stderr + result.stdout
      );
      assert.equal(
        result.stdout.replace(
          'Incomplete coverage (--fail-on-incomplete)\n\n',
          ''
        ),
        expected + '\n'
      );
    }
  }
});
