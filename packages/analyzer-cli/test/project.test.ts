import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '@ts7-lit-analyzer/analyzer-core';
import {analyzeProject} from '../dist/analysis.js';
import {renderReport} from '../dist/report.js';
import {selectFiles} from '../dist/selection.js';

const binPath = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
const tag = "import {html} from 'lit-html';\nimport 'counter';\n";
const valid = 'html`<counter-element .count=${1}></counter-element>`;';
const invalid = "html`<counter-element .count=${'bad'}></counter-element>`;";
const component = 'node_modules/counter/index.ts';

async function fixture(t: TestContext, sources: Record<string, string>) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'lit-cli-')));
  t.after(() => rm(cwd, {force: true, recursive: true}));

  const files = {
    'package.json': '{"type":"module"}',
    'tsconfig.json':
      '{"compilerOptions":{"module":"NodeNext","strict":true},"include":["views"]}',
    'node_modules/lit-html/package.json':
      '{"name":"lit-html","types":"./index.d.ts"}',
    'node_modules/lit-html/index.d.ts':
      'export declare function html(strings: TemplateStringsArray, ...values: unknown[]): unknown;',
    'node_modules/counter/package.json':
      '{"name":"counter","types":"./index.ts"}',
    [component]:
      "export class Counter extends HTMLElement { count = 0; active = false; }\ncustomElements.define('counter-element', Counter);",
    ...sources,
  };

  for (const [file, text] of Object.entries(files)) {
    const path = join(cwd, file);
    await mkdir(dirname(path), {recursive: true});
    await writeFile(path, text);
  }
  return cwd;
}

function check(cwd: string, status: number, ...args: string[]) {
  const result = spawnSync(process.execPath, [binPath, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr || result.stdout);
  if (status === 2) {
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
    return result.stderr;
  }
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('no inputs selects the current directory and project lookup starts there', async (t) => {
  const cwd = await fixture(t, {
    'views/card.ts': tag + invalid,
    'views/sub/valid.ts': tag + valid,
    'excluded.ts': tag + invalid,
    'views/types.d.ts': '',
    'partial.json': '{"files":["views/sub/valid.ts"]}',
  });

  const report = check(cwd, 1);
  assert.equal(check(cwd, 1, '.'), report);
  assert.match(report, /Checked 2 files\. 1 error/);
  assert.match(report, /views\/card.ts:3:24–3:29/);
  assert.equal(
    check(cwd, 1, 'views', 'views/card.ts', 'views/**/*.{ts,js}'),
    report
  );
  assert.match(check(join(cwd, 'views/sub'), 0), /Checked 1 file\. 0 errors/);
  assert.match(
    check(cwd, 0, '--project', 'partial.json', 'views'),
    /Checked 1 file/
  );

  await writeFile(
    join(cwd, 'views/tsconfig.json'),
    '{"files":["sub/valid.ts"]}'
  );
  assert.match(check(join(cwd, 'views'), 0), /Checked 1 file/);
  assert.match(
    check(join(cwd, 'views'), 1, '--project', '..', 'card.ts'),
    /card.ts:/
  );
  assert.match(check(cwd, 2, 'views/card.ts', 'excluded.ts'), /excluded.ts/);
  assert.match(check(cwd, 2, 'views/types.d.ts'), /types.d.ts/);
  assert.match(check(cwd, 2, 'views', 'missing*.ts'), /missing\*\.ts/);
  assert.match(check(cwd, 2, '--project', 'absent.json'), /absent.json/);
});

test('directory inputs include project dotfiles and nested hidden directories', async (t) => {
  const cwd = await fixture(t, {
    'tsconfig.json': JSON.stringify({
      files: ['app.ts', '.entry.ts', 'views/.hidden/bad.ts'],
    }),
    'app.ts': tag + valid,
    '.entry.ts': tag + invalid,
    'views/.hidden/bad.ts': tag + invalid,
    '.excluded.ts': tag + invalid,
  });

  const direct = check(cwd, 1, 'app.ts', '.entry.ts', 'views/.hidden/bad.ts');
  assert.match(direct, /Checked 3 files\. 2 errors/);
  assert.equal(check(cwd, 1), direct);
  assert.equal(check(cwd, 1, '.'), direct);
  assert.equal(check(cwd, 1, 'views'), check(cwd, 1, 'views/.hidden/bad.ts'));
});

test('openable TS7 configs with diagnostics still allow checks', async (t) => {
  const cwd = await fixture(t, {'views/a.ts': tag + invalid});
  for (const text of [
    '{"compilerOptions":{"unknownTestOption":true},"files":["views/a.ts"]}',
    '{"files":["views/a.ts"]',
  ]) {
    await writeFile(join(cwd, 'tsconfig.json'), text);
    assert.match(check(cwd, 1), /no-incompatible-type-binding/);
  }

  await rm(join(cwd, 'tsconfig.json'));
  assert.match(check(cwd, 2), /tsconfig.json/);
});

test('selection handles all source extensions, orders once and prunes dependencies', async (t) => {
  const paths = ['js', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'mjs', 'cjs'].map(
    (ext) => 'views/input.' + ext
  );
  const cwd = await fixture(t, {
    ...Object.fromEntries(paths.map((path) => [path, ''])),
    'views/api.d.cts': '',
    'views/api.d.ts': '',
    'views/api.d.mts': '',
    'views/node_modules/excluded/path.ts': '',
    'views/.git/ignored.ts': '',
    'views/.hidden/node_modules/excluded/path.ts': '',
    'views/.hidden/.types.d.ts': '',
  });
  const calls: string[] = [];
  const files = await selectFiles(
    cwd,
    ['views', 'views/input.ts', 'views/**/*'],
    {
      async validateProjectSourceFile(file) {
        calls.push(file);
        return true;
      },
    }
  );
  assert.deepEqual(files, paths.map((path) => join(cwd, path)).sort());
  assert.deepEqual(calls, files);
});

test('imported non-roots are eligible, explicit dependency inputs invalidate the whole request', async (t) => {
  const cwd = await fixture(t, {
    'views/app.ts': tag + "import '../shared.js';\n" + invalid,
    'shared.ts': tag + invalid,
    'other/ignored.ts': tag + invalid,
  });
  assert.match(check(cwd, 1, 'shared.ts'), /Checked 1 file\. 1 error/);
  assert.match(check(cwd, 1, 'views/app.ts'), /no-incompatible-type-binding/);
  assert.match(
    check(cwd, 2, 'views/app.ts', component),
    /node_modules\/counter\/index.ts/
  );
  assert.match(check(cwd, 2, 'other'), /No eligible/);
});

test('the core and CLI agree on property, boolean and event diagnostics', async (t) => {
  const cwd = await fixture(t, {
    'views/card.ts':
      tag +
      valid +
      '\n' +
      invalid +
      '\nhtml`<input ?disabled=${1} @click=${0}>`;',
  });
  const file = join(cwd, 'views/card.ts');
  const registry = await createRegistrySession({
    mode: 'consumer',
    currentDirectory: cwd,
    configFileName: join(cwd, 'tsconfig.json'),
  });
  try {
    const direct =
      await createTemplateAnalysisSession(registry).analyzeFile(file);
    assert.deepEqual(
      direct.diagnostics.map((d) => d.source),
      [
        'no-incompatible-type-binding',
        'no-incompatible-type-binding',
        'no-noncallable-event-binding',
      ]
    );
    const report = await analyzeProject(cwd, [file]);
    assert.deepEqual(report.diagnostics, direct.diagnostics);
    assert.deepEqual(report.issues, []);
    const list = check(cwd, 1, '--format', 'list');
    for (const diagnostic of direct.diagnostics) {
      assert.ok(list.includes(diagnostic.message));
    }
    assert.match(list, /Checked 1 file\. 3 errors/);
    assert.ok(
      check(cwd, 1, '--format', 'markdown').includes(
        'boolean \\| null \\| undefined'
      )
    );
  } finally {
    await registry.dispose();
  }
});

test('issues describe incomplete coverage without changing diagnostic counts', async (t) => {
  const child = 'html`<div>${missing}</div>`;';
  const cwd = await fixture(t, {
    'views/a.ts': tag + child,
    'views/b.ts': tag + invalid,
  });
  const issueOnly = check(cwd, 0, 'views/a.ts');
  assert.match(issueOnly, /Incomplete coverage/);
  assert.match(issueOnly, /binding-type-unavailable/);
  assert.match(issueOnly, /0 errors/);
  const mixed = check(cwd, 1);
  assert.match(mixed, /Incomplete coverage/);
  assert.match(mixed, /Checked 2 files\. 1 error/);

  const missingRange = await renderReport(
    {
      fileCount: 1,
      diagnostics: [],
      issues: [{code: 'missing', message: 'No source range'}],
    },
    cwd,
    {format: 'list', color: false}
  );
  assert.match(missingRange, /No source range/);
  assert.doesNotMatch(missingRange, /\d+:\d+/);
});

test('ranges use UTF-16, strip the BOM and preserve CRLF and repeated names', async (t) => {
  const line = "html`🙂<counter-element .count=${'bad'}></counter-element>`;";
  const cwd = await fixture(t, {
    'views/[card].ts':
      '\uFEFF' + (tag + valid + '\n').replaceAll('\n', '\r\n') + line,
  });
  const start = line.indexOf('count=') + 1;
  for (const format of ['code', 'list', 'markdown']) {
    const text = check(
      cwd,
      1,
      '--format',
      format,
      '--no-color',
      'views/[card].ts'
    );
    assert.ok(text.includes(`4:${start}–4:${start + 5}`), text);
    assert.ok(!text.includes('\x1b'));
    assert.match(text, /no-incompatible-type-binding/);
    if (format === 'code') {
      assert.ok(text.includes(line.replace('.count', '.⟦count⟧')));
    }
    if (format === 'markdown') assert.ok(text.includes('\\[card\\].ts'));
  }
});

test('one session is disposed before publishing a result or reporting failure', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + invalid,
    'views/b.ts': tag + valid,
  });
  const probe = new URL('./observe-session.ts', import.meta.url);
  function run(failure: string, extra: string[] = []) {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        probe.href,
        binPath,
        'views/b.ts',
        'views',
        'views/*.ts',
        ...extra,
      ],
      {
        cwd,
        encoding: 'utf8',
        timeout: 30000,
        env: {...process.env, CLI_TEST_FAILURE: failure},
      }
    );
    assert.ifError(result.error);
    return result;
  }

  const success = run('');
  assert.equal(success.status, 1, success.stderr);
  assert.deepEqual(success.stderr.trim().split('\n'), [
    'opened',
    'batch a.ts,b.ts',
    'a.ts: 1 findings',
    'b.ts: 0 findings',
    'disposed',
  ]);

  const issues = run('issues');
  assert.equal(issues.status, 1, issues.stderr);
  assert.match(
    issues.stdout,
    /views\/a\.ts  issue  File omitted  \(fallback\)/
  );
  assert.match(
    issues.stdout,
    /views\/b\.ts  issue  Explicit source  \(origin\)/
  );
  assert.match(issues.stdout, /Checked 2 files\. 1 error/);

  const invalidInput = run('', [component]);
  assert.equal(invalidInput.status, 2);
  assert.equal(invalidInput.stdout, '');
  assert.match(invalidInput.stderr, /^opened\ndisposed\n/);
  assert.doesNotMatch(invalidInput.stderr, /batch/);

  const failure = run('b.ts');
  assert.equal(failure.status, 2, failure.stderr);
  assert.equal(failure.stdout, '');
  assert.match(
    failure.stderr,
    /^opened\nbatch a\.ts,b\.ts\na\.ts: 1 findings\ndisposed\nCannot analyze .*b\.ts\n$/
  );

  const unopened = run('open');
  assert.equal(unopened.status, 2);
  assert.equal(unopened.stdout, '');
  assert.match(
    unopened.stderr,
    /Cannot open TypeScript project: .*tsconfig\.json/
  );
});
test('warnings, errors and independent incomplete coverage in all formats', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag + 'html`<!-- @ts-ignore --><input .value=${42}><div>${missing}`;',
    'views/b.ts': tag + invalid,
  });
  for (const format of ['list', 'markdown', 'code']) {
    const warning = check(cwd, 0, '--format', format, 'views/a.ts');
    assert.match(warning, /no-unclosed-tag/);
    assert.match(warning, /0 errors\. 1 warning/);
    assert.match(warning, /binding-type-unavailable/);
    assert.doesNotMatch(warning, /no-incompatible-type-binding/);
    assert.match(check(cwd, 1, '--format', format), /1 error\. 1 warning/);
  }
});

test('ordered batches reproduce sequential reports including CRLF, emoji and imported metadata', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': (tag + invalid.replace('html`', 'html`🙂')).replaceAll(
      '\n',
      '\r\n'
    ),
    'views/b.ts': tag + 'html`<div>${missing}`;',
    'views/c.ts': tag + valid,
    'views/d.ts':
      tag +
      "import '../helper.js';\n" +
      invalid.replaceAll('counter-element', 'other-element'),
    'helper.ts':
      tag +
      "export class Other extends HTMLElement { count = 0; } customElements.define('other-element', Other);" +
      invalid,
  });

  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    configFileName: join(cwd, 'tsconfig.json'),
    currentDirectory: cwd,
  });

  t.after(() => registry.dispose());
  const inputs = ['views/d.ts', 'views', 'views/**/*.ts'];
  const files = await selectFiles(cwd, inputs, registry);
  assert.equal(files.length, 4);
  await registry.collectScope(files, {projectSourcesOnly: true});
  const session = createTemplateAnalysisSession(registry);
  const sequential = [];
  for (const file of files) {
    sequential.push(await session.analyzeFile(file));
  }

  const report = {
    fileCount: files.length,
    diagnostics: sequential.flatMap((result) => result.diagnostics),
    issues: sequential.flatMap((result) =>
      result.issues.map((issue) => ({
        ...issue,
        fileName: issue.fileName ?? result.fileName,
      }))
    ),
  };

  assert.equal(
    report.diagnostics.filter(({severity}) => severity === 'error').length,
    2
  );
  assert.equal(
    report.diagnostics.filter(({severity}) => severity === 'warning').length,
    1
  );
  assert.equal(report.issues.length, 1);
  assert.deepEqual(await analyzeProject(cwd, inputs), report);
  for (const format of ['code', 'list', 'markdown'] as const) {
    const expected = await renderReport(report, cwd, {format, color: false});
    assert.equal(
      check(cwd, 1, '--format', format, '--no-color', ...inputs),
      expected + '\n'
    );
  }
});
