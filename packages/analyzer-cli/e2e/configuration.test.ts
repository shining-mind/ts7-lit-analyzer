import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {symlinkSync, writeFileSync, readFileSync} from 'node:fs';
import {createTestProject} from '../../../tests/project-builder.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'vitest';
import {evaluatePolicy} from '../dist/outcome.js';
import {
  fixtureDirectory,
  pluginProject,
  casingProject,
  customDataProject,
} from '../../../tests/cli-fixture.js';

test('built TS7 CLI reports the core span for the real Lit fixture', async () => {
  const {createRegistrySession, createTemplateAnalysisSession} =
    await import('@ts7-lit-analyzer/analyzer-core');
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
    const bin = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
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
      assert.match(
        cli.stdout,
        format === 'code'
          ? /1 error, 0 warnings\)\nChecked 1 file\./
          : /Checked 1 file\. 1 error/
      );
    }
  } finally {
    await registry.dispose();
  }
});
test('TS7 plugin data, warning policy, inheritance and destinations', (t) => {
  const {cwd, save, code, project} = pluginProject(t);
  const cli = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
  const ts7 = (dir: string, status: number, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: join(cwd, dir),
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    return result.stdout;
  };
  save('tsconfig.json', project('error'));
  ts7('.', 1, 'src/a.ts');
  ts7('.', 0, 'src/a.ts', '--rules.no-unknown-tag-name', 'off');
  save('base.json', project('error'));
  save('tsconfig.json', {extends: './base.json'});
  ts7('src', 1, 'a.ts');
  save('tsconfig.json', project('warn'));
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
    /0 errors, 1 warning\)\nChecked 1 of 2/
  );
  writeFileSync(
    join(cwd, 'src/a.ts'),
    code.replace('<x-unknown>', '<!-- @ts-ignore --><x-unknown>')
  );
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

test('TS7 CLI preserves custom literal casing in text and expressions', (t) => {
  const {run} = casingProject(t);
  const result = run('choices.ts');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const lines = [...result.stdout.matchAll(/(\d+):\d+[^\n]*?\berror\b/g)].map(
    (match) => Number(match[1])
  );
  assert.deepEqual(lines, [3, 3, 4, 4], result.stdout);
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
  const {root: cwd, write} = createTestProject(t.onTestFinished);
  symlinkSync(
    fileURLToPath(
      new URL(
        '../../../tests/fixtures/reference/node_modules/',
        import.meta.url
      )
    ),
    join(cwd, 'node_modules'),
    'dir'
  );
  const {createRegistrySession, createTemplateAnalysisSession} =
    await import('@ts7-lit-analyzer/analyzer-core');
  const {renderReport} = await import('../dist/report.js');
  const CLI = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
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
  write('package.json', '{"type":"module"}');
  write('names.json', '{"version":1,"tags":[{"name":"x-known"}]}');
  const config = write(
    'tsconfig.json',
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
    write(matrix.findIndex((row) => row[0] === type) + '.ts', code);
  }
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    currentDirectory: cwd,
    configFileName: config,
  });
  t.onTestFinished(() => registry.dispose());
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
      outcome: evaluatePolicy({errors, warnings: 0, issues: incomplete}, {}),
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
