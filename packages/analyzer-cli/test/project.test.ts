import {existsSync, unlinkSync, linkSync} from 'node:fs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  readFile,
  readdir,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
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
const plugin = 'ts7-lit-analyzer';
function settings(options: Record<string, unknown>) {
  return JSON.stringify({
    compilerOptions: {
      module: 'NodeNext',
      plugins: [{name: plugin, ...options}],
    },
    include: ['views'],
  });
}

function invoke(cwd: string, status: number, args: string[], failure?: string) {
  const probe = new URL('./observe-session.ts', import.meta.url);
  const command = failure === undefined ? [] : ['--import', probe.href];
  const result = spawnSync(process.execPath, [...command, binPath, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
    env: {...process.env, CLI_TEST_FAILURE: failure},
  });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr + result.stdout);
  if (status === 2) assert.equal(result.stdout, '');
  return result;
}

test('the selected project supplies effective JSONC plugin data and paths', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag + 'html`<button tone="other"></button><x-known></x-known>`;',
    'views/tsconfig.json': settings({disable: true}),
    'node_modules/shared/package.json': '{"tsconfig":"base.json"}',
    'node_modules/shared/base.json': settings({
      strict: true,
      customHtmlData: './names.json',
    }),
    'node_modules/shared/names.json': JSON.stringify({
      version: 1.1,
      tags: [
        {name: 'x-known'},
        {name: 'button', attributes: [{name: 'tone', valueSet: 'tones'}]},
      ],
      valueSets: [{name: 'tones', values: [{name: 'dark'}]}],
    }),
    'other.json': settings({disable: true}),
    'tsconfig.json':
      '{ // selected\n "extends":["./other", "shared"], "include":["views"], }',
  });
  const output = check(
    join(cwd, 'views'),
    1,
    '--project',
    '..',
    'a.ts',
    '.',
    '*.ts'
  );
  assert.match(output, /no-incompatible-type-binding/);
  assert.doesNotMatch(output, /no-unknown/);
  assert.match(output, /Checked 1 file. 1 error/);
  const file = join(cwd, 'tsconfig.json');
  const replace = (plugins: unknown[]) =>
    writeFile(
      file,
      JSON.stringify({
        extends: 'shared',
        compilerOptions: {plugins},
        include: ['views'],
      })
    );
  await replace([]);
  check(cwd, 0);
  await replace([{name: 'ts-lit-plugin', disable: true}, {name: 'other'}, {}]);
  const result = invoke(cwd, 0, []);
  assert.match(result.stderr, /ts-lit-plugin.*ts7-lit-analyzer/);
  assert.match(result.stdout, /Checked/);
  await replace([{name: plugin}, {name: 'ts-lit-plugin'}]);
  check(cwd, 0);
  await replace([{name: plugin}, {name: plugin}]);
  assert.match(check(cwd, 2), /duplicate/);
  check(cwd, 0, '--version');
  assert.match(check(cwd, 0, '--help'), /--rules/);
  await writeFile(file, '{"extends":"./tsconfig"}');
  assert.match(check(cwd, 2), /Circular/);
});

test('reject invalid settings and data before checking or disabling', async (t) => {
  const cwd = await fixture(t, {'views/a.ts': tag + invalid, 'bad.json': '{'});
  const errors = [
    {strict: 1},
    {logging: 'trace'},
    {disable: 0},
    {securitySystem: 'ClosureSafeTypes'},
    {skipCssChecks: 1},
    {maxProjectImportDepth: 1},
    {format: {}},
    {disableSuggestions: true},
    {rules: {'no-invalid-css': 'sometimes'}},
    {rules: {unknown: true}},
    {rules: {'no-unknown-event': ['error', {}]}},
    {rules: {'no-unknown-event': 'sometimes'}},
    {globalTags: ['bad tag']},
    {externalHtmlTagNames: [false]},
    {globalEvents: [null]},
    {globalAttributes: ['']},
    {htmlTemplateTags: ['not valid']},
    {cssTemplateTags: ['view'], htmlTemplateTags: ['view']},
    ...[
      'bad.json',
      'missing.json',
      'https://invalid.invalid/data.json',
      {version: 2},
      {version: 1, tags: {}},
      {version: 1, globalAttributes: [{name: 'tone', valueSet: 'missing'}]},
    ].map((customHtmlData) => ({customHtmlData})),
  ];
  for (const item of errors) {
    await writeFile(
      join(cwd, 'tsconfig.json'),
      settings({disable: true, ...item})
    );
    const message = check(cwd, 2);
    assert.match(message, /tsconfig.json/);
    assert.ok(message.includes(Object.keys(item)[0]), message);
  }
  for (const flag of [
    '--outFile',
    '--maxWarnings',
    '--failFast',
    '--rules.bad',
  ])
    assert.ok(check(cwd, 2, flag, '0').includes(flag));
  for (const value of [
    '',
    '-2',
    '-0.1',
    '1.2',
    '9007199254740992',
    '0x1',
    'NaN',
  ])
    assert.match(check(cwd, 2, '--max-warnings', value), /--max-warnings/);
});

test('strict precedence, scalar migration, aliases and explicit CLI overrides', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag + 'html`<x-unknown></x-unknown><div @notreal=${()=>{}}></div>`;',
    'tsconfig.json': settings({
      strict: true,
      checkUnknownEvents: true,
      rules: {'no-unknown-event': [2]},
    }),
  });
  assert.match(check(cwd, 1), /1 error. 1 warning/);
  assert.match(check(cwd, 1, '--no-strict'), /1 error\.$/m);
  assert.match(
    check(
      cwd,
      0,
      '--rules.no-unknown-event=off',
      '--rules.no-unknown-event',
      'warn'
    ),
    /2 warnings/
  );
  const {configure} = await import('../dist/options.js');
  const file = join(cwd, 'tsconfig.json');
  const config = async (options: Record<string, unknown>) => {
    await writeFile(file, settings(options));
    return configure(file, {format: 'code', color: false}).options;
  };
  for (const [values, level] of [
    [[false, 0, 'off'], 'off'],
    [[true, 1, 'on', 'warn', 'warning'], 'warn'],
    [[2, 'error'], 'error'],
  ] as const) {
    for (const value of values) {
      const rules = {'no-unknown-event': [value], 'no-unknown-tag-name': value};
      assert.deepEqual((await config({rules})).rules, {
        'no-unknown-event': level,
        'no-unknown-tag-name': level,
      });
    }
  }
  const aliases = {
    skipMissingImports: true,
    skipUnknownTags: true,
    skipUnknownProperties: true,
    skipUnknownSlots: true,
    skipUnknownAttributes: true,
    skipTypeChecking: true,
    checkUnknownEvents: true,
  };
  const options = await config({
    ...aliases,
    externalHtmlTagNames: ['x-old'],
    globalTags: ['x-new'],
    securitySystem: 'off',
    rules: {'no-invalid-boolean-binding': 2},
  });
  assert.deepEqual(
    options.rules,
    Object.fromEntries(
      [
        'missing-import',
        'unknown-tag-name',
        'unknown-property',
        'unknown-slot',
        'unknown-attribute',
        'noncallable-event-binding',
        'boolean-in-attribute-binding',
        'complex-attribute-binding',
        'nullable-attribute-binding',
        'incompatible-type-binding',
        'incompatible-property-type',
        'unknown-event',
        'invalid-boolean-binding',
      ].map((key) => [
        'no-' + key,
        key === 'unknown-event'
          ? 'warn'
          : key === 'invalid-boolean-binding'
            ? 'error'
            : 'off',
      ])
    )
  );
  assert.deepEqual(
    options.htmlData?.map((scope) => scope.tag),
    [undefined, 'x-new']
  );
  assert.deepEqual(
    (
      await config(
        Object.fromEntries(Object.keys(aliases).map((key) => [key, false]))
      )
    ).rules,
    {}
  );
});

test('configured tags preserve suppression and canonical aliases and classify CSS separately', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag +
      "import {html as canonical} from 'lit-html';\n" +
      invalid.replace('html', 'view') +
      invalid.replace('html', 'canonical') +
      invalid.replace('html`', 'view`<!-- @ts-ignore -->') +
      invalid.replace('html', 'theme.sheet'),
    'tsconfig.json': settings({
      htmlTemplateTags: ['view'],
      cssTemplateTags: ['theme.sheet'],
    }),
  });
  const result = check(cwd, 1, '--format', 'list', '--no-color');
  assert.match(result, /2 errors/);
  const file = join(cwd, 'views/a.ts');
  const registry = await createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    currentDirectory: cwd,
    configFileName: join(cwd, 'tsconfig.json'),
  });
  t.after(() => registry.dispose());
  const direct = await createTemplateAnalysisSession(registry, {
    htmlTemplateTags: ['view'],
    cssTemplateTags: ['theme.sheet'],
  }).analyzeFile(file);
  assert.equal(direct.documents.length, 3);
  assert.equal(direct.cssDocuments.length, 1);
  assert.equal(
    result,
    (await renderReport(
      {
        fileCount: 1,
        diagnostics: [...direct.diagnostics],
        issues: [...direct.issues],
      },
      cwd,
      {format: 'list', color: false}
    )) + '\n'
  );
  await writeFile(join(cwd, 'tsconfig.json'), settings({disable: true}));
  for (const strict of [false, true]) {
    const disabled = invoke(cwd, strict ? 1 : 0, [
      'missing.ts',
      '--out-file',
      'saved.txt',
      ...(strict ? ['--fail-on-incomplete'] : []),
    ]);
    assert.match(disabled.stderr, /disabled/);
    assert.equal(disabled.stdout, '');
    assert.equal(existsSync(join(cwd, 'saved.txt')), false);
  }
});

test('quiet retains policy failures and totals across formats', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag + 'html`<!-- @ts-ignore --><input .value=${42}><div>${missing}`;',
    'views/b.ts': tag + invalid,
  });
  for (const format of ['list', 'markdown', 'code']) {
    const args = ['--quiet', '--format', format, 'views/a.ts'];
    for (const limit of ['-1', '1', '2'])
      assert.match(
        check(cwd, 0, ...args, '--max-warnings', limit),
        /0 errors. 1 warning/
      );
    const failure = check(cwd, 1, ...args, '--max-warnings=0');
    assert.match(failure, /--max-warnings 0/);
    assert.match(failure, /binding-type-unavailable/);
    assert.doesNotMatch(failure, /no-unclosed-tag|no-incompatible/);
    const combined = check(
      cwd,
      1,
      ...args,
      'views/b.ts',
      '--fail-on-incomplete',
      '--max-warnings',
      '0'
    );
    assert.match(combined, /1 error. 1 warning/);
    assert.match(combined, /--fail-on-incomplete/);
  }
});
test('exports and package tsconfig bases protect the actual resolved entry', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + invalid,
    'node_modules/@test/settings/tsconfig.json': settings({disable: true}),
    'node_modules/@test/settings/preset.json': settings({
      skipTypeChecking: true,
    }),
    'node_modules/@test/settings/hidden.json': settings({disable: true}),
  });
  const base = join(cwd, 'node_modules/@test/settings');
  for (const [suffix, manifest] of [
    ['', {exports: './preset.json', tsconfig: './hidden.json'}],
    ['/shared', {exports: {'./shared': './preset.json'}}],
    [
      '/shared',
      {exports: {'./*': {types: './preset.json', default: './hidden.json'}}},
    ],
    ['', {tsconfig: './preset'}],
  ] as const) {
    await writeFile(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({extends: '@test/settings' + suffix, include: ['views']})
    );
    await writeFile(join(base, 'package.json'), JSON.stringify(manifest));
    assert.match(check(cwd, 0), /Checked 1 file. 0 errors/);
    assert.match(
      check(cwd, 2, '--out-file', join(base, 'preset.json')),
      /conflicts/
    );
  }
  await writeFile(
    join(cwd, 'tsconfig.json'),
    JSON.stringify({extends: '@test/settings/hidden', include: ['views']})
  );
  await writeFile(
    join(base, 'package.json'),
    JSON.stringify({exports: './preset.json'})
  );
  assert.match(check(cwd, 2), /extends.*@test\/settings\/hidden/);
});

test('unresolved extends fails before selection and preserves the report', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + valid,
    'config/base.json': JSON.stringify({extends: './missing.json'}),
    'later.json': settings({disable: true}),
    'report.txt': 'previous report',
  });

  for (const [bases, declaring, missing] of [
    ['./missing.json', 'tsconfig.json', './missing.json'],
    ['@test/missing', 'tsconfig.json', '@test/missing'],
    [['./config/base', './later.json'], 'config/base.json', './missing.json'],
    [['./later.json', '@test/missing'], 'tsconfig.json', '@test/missing'],
  ] as const) {
    await writeFile(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({extends: bases, include: ['views']})
    );
    const {stderr} = invoke(cwd, 2, ['--out-file', 'report.txt'], '');
    assert.match(stderr, /extends/);
    assert.ok(stderr.includes(join(cwd, declaring)), stderr);
    assert.ok(stderr.includes(missing), stderr);
    assert.doesNotMatch(stderr, /opened|batch/);
    assert.equal(
      await readFile(join(cwd, 'report.txt'), 'utf8'),
      'previous report'
    );
  }
});

test('early stop preserves shared metadata, checked prefixes and disposal', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + 'html`<late-box .count=${"bad"}></late-box><div>`;',
    'views/b.ts': tag + 'html`<div><span>`;',
    'views/c.ts':
      tag +
      'export class Box extends HTMLElement {count=0;}customElements.define("late-box",Box);' +
      invalid,
  });
  const args = ['--fail-fast', '--format', 'list', '--no-color'];
  const full = invoke(cwd, 1, args.slice(1), '');
  assert.match(full.stderr, /batch a.ts,b.ts,c.ts/);
  const early = invoke(cwd, 1, args, '');
  assert.match(early.stderr, /opened\nbatch a.ts\na.ts: 2 findings\ndisposed/);
  assert.match(early.stdout, /Checked 1 of 3/);
  assert.deepEqual(
    early.stdout.split('\n').filter((line) => line.startsWith('views/')),
    full.stdout.split('\n').filter((line) => line.startsWith('views/a.ts'))
  );
  const warnings = [
    ...args,
    '--rules.no-incompatible-type-binding',
    'off',
    '--max-warnings',
    '1',
  ];
  const middle = invoke(cwd, 1, warnings, '');
  assert.match(
    middle.stderr,
    /opened\nbatch a.ts\na.ts: 1 findings\nbatch b.ts\nb.ts: 2 findings\ndisposed/
  );
  assert.match(middle.stdout, /Checked 2 of 3.*3 warnings/);
  assert.equal(
    invoke(cwd, 1, [...warnings, '--quiet'], '').stderr,
    middle.stderr
  );
  assert.equal(
    check(cwd, 0, ...warnings, '--max-warnings=3'),
    check(cwd, 0, ...warnings.slice(1), '--max-warnings=3')
  );
  const bad = invoke(cwd, 2, [...args, component], '');
  assert.doesNotMatch(bad.stderr, /batch/);
  assert.match(bad.stderr, /opened\ndisposed/);
  const late = invoke(cwd, 2, warnings, 'b.ts');
  assert.match(late.stderr, /disposed\nCannot analyze/);
  await writeFile(
    join(cwd, 'views/a.ts'),
    tag + 'html`<div>${missing}</div>`;'
  );
  await writeFile(join(cwd, 'views/b.ts'), tag + invalid);
  assert.match(check(cwd, 1, ...args), /Checked 2 of 3/);
  assert.match(
    check(cwd, 1, ...args, '--fail-on-incomplete'),
    /Checked 1 of 3/
  );
});

test('report logging, replacement and failures stay isolated from stdout', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + invalid + 'html`<div>${missing}</div>`;',
    'result.txt': 'old',
  });
  const args = ['--quiet', '--out-file', 'result.txt'];
  for (const logging of ['off', 'error', 'warn', 'debug', 'verbose']) {
    await writeFile(join(cwd, 'tsconfig.json'), settings({logging}));
    const result = invoke(cwd, 1, args);
    assert.equal(result.stdout, '');
    if (['error', 'off'].includes(logging)) assert.equal(result.stderr, '');
    else assert.match(result.stderr, /Incomplete coverage/);
    if (logging === 'debug' || logging === 'verbose')
      assert.match(
        result.stderr,
        /Project .*configuration .*profile default[\s\S]*Selected 1[\s\S]*Stop reason: errors/
      );
    if (logging === 'verbose')
      assert.match(result.stderr, /Checked .*a\.ts[\s\S]*Analysis .*ms/);
    else assert.doesNotMatch(result.stderr, /a\.ts/);
    assert.doesNotMatch(result.stderr, /counter-element/);
  }
  await writeFile(join(cwd, 'tsconfig.json'), settings({logging: 'off'}));
  assert.match(invoke(cwd, 1, [...args, '--debug']).stderr, /Stop reason/);
  const output = join(cwd, 'result.txt');
  const saved = check(cwd, 1, '--quiet', '--no-color');
  assert.equal(await readFile(output, 'utf8'), saved);
  for (const failure of ['a.ts', 'dispose', 'read']) {
    const result = invoke(cwd, 2, args, failure);
    assert.equal(result.stderr.match(/^disposed$/gm)?.length, 1);
    assert.equal(await readFile(output, 'utf8'), saved);
  }
  assert.equal(
    (await readdir(cwd)).some((name) => name.startsWith('.lit-')),
    false
  );
});

test('the destination is checked again after the temporary file is written', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + valid,
    'result.txt': 'old',
  });
  const input = join(cwd, 'views/a.ts');
  const output = join(cwd, 'result.txt');
  const {ReportDestination} = await import('../dist/output.js');
  const destination = new ReportDestination(output);
  destination.protect(input);
  const pending = destination.publish('new');
  unlinkSync(output);
  linkSync(input, output);
  await assert.rejects(pending, /conflicts/);
  assert.equal(await readFile(output, 'utf8'), tag + valid);
  assert.equal(
    (await readdir(cwd)).some((name) => name.startsWith('.lit-')),
    false
  );
});
test('duplicate JSONC keys select and protect the final base and HTML data', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + invalid,
    'one.json': settings({disable: true}),
    'two.json':
      '{"compilerOptions":{"plugins":[]},"compilerOptions":{"plugins":[],"plugins":[{"name":"ts7-lit-analyzer","customHtmlData":"./data.json"}]}}',
    'data.json': '{"version":1}',
    'tsconfig.json':
      '{"extends":"./one","extends":"./two","include":["views"]}',
  });
  assert.match(check(cwd, 1), /1 error/);
  for (const file of ['two.json', 'data.json']) {
    const path = join(cwd, file);
    const bytes = await readFile(path);
    assert.match(check(cwd, 2, '--out-file', file), /conflicts/);
    assert.deepEqual(await readFile(path), bytes);
  }
});

test('inline names and referenced sets apply with ordinary case-sensitive events', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts':
      tag +
      'html`<x-host></x-host><button tenant="A" tone="dark" @ready=${()=>{}} @done=${()=>{}}></button><button tone="light" @Ready=${()=>{}}></button><div tone="light" @done=${()=>{}}></div>`;',
    'tsconfig.json': settings({
      strict: true,
      globalTags: ['x-host'],
      globalEvents: ['ready'],
      globalAttributes: ['tenant'],
      rules: {'no-unknown-event': 'error'},
      customHtmlData: [
        {
          version: 1.1,
          tags: [
            {
              name: 'button',
              attributes: [{name: 'tone', valueSet: 'extra'}, {name: 'ondone'}],
            },
          ],
          valueSets: [{name: 'extra', values: [{name: 'light'}]}],
        },
        {
          version: 1,
          globalAttributes: [{name: 'tone', values: [{name: 'dark'}]}],
        },
      ],
    }),
  });
  const result = check(cwd, 1, '--format', 'list');
  assert.match(result, /Unknown event 'Ready'/);
  assert.match(result, /Unknown event 'done'/);
  assert.match(result, /no-incompatible-type-binding/);
  assert.match(result, /3 errors\.$/m);
  assert.doesNotMatch(result, /Incomplete coverage|[0-9] warning/);
});

test('CSS and configured SCSS share skip, rule and flag precedence', async (t) => {
  const options = {skipCssChecks: true, scssTemplateTags: ['theme.sheet']};
  const cwd = await fixture(t, {
    'views/a.ts':
      tag +
      'html`<style>a { typo-css: red }</style>`;\r\ntheme.sheet`$ink: red; a { typo-sass: $ink }`;',
    'tsconfig.json': settings(options),
  });
  const flags = ['--format', 'list', '--no-color'];
  assert.doesNotMatch(check(cwd, 0, ...flags), /no-invalid-css/);
  await writeFile(
    join(cwd, 'tsconfig.json'),
    settings({...options, rules: {'no-invalid-css': [2]}})
  );
  const result = check(cwd, 1, ...flags);
  assert.match(result, /3:17–3:25.*error.*typo-css.*no-invalid-css/);
  assert.match(result, /4:28–4:37.*error.*typo-sass.*no-invalid-css/);
  assert.match(
    check(cwd, 0, ...flags, '--rules.no-invalid-css=warn'),
    /2 warnings/
  );
  assert.doesNotMatch(
    check(cwd, 0, ...flags, '--rules.no-invalid-css=off'),
    /no-invalid-css/
  );
});
