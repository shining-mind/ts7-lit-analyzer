import {
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const out = '.test-dist/experiment/';
const rules = 'packages/analyzer-core/src/template/rules';
const cases = readdirSync(rules)
  .map((name) => rules + '/' + name + '/rule.test.ts')
  .filter((f) => existsSync(f));
assert.equal(cases.length, 23);
const cli = 'packages/analyzer-cli/test/project.test.ts';
const spy = 'packages/cem-analyzer-ts7/test/tagged-templates.test.ts';
const controls = 'runner-controls';
mkdirSync(controls + '/src', {recursive: true});
writeFileSync(controls + '/.gitignore', '*\n');
writeFileSync(
  controls + '/src/marker.ts',
  'export const answer: number = 42;\n'
);
const env = {...process.env, NO_COLOR: '1', CI: '1'};
delete env.FORCE_COLOR;
const verdicts = [];
for (const [name, mod] of [
  ['node', 'node:test'],
  ['vitest', 'vitest'],
  ['rstest', '@rstest/core'],
]) {
  const node = name === 'node';
  const vite = name === 'vitest';
  function copy(file) {
    if (node) return file;
    const target = file.replace('.test.ts', '.' + name + '.test.ts');
    const body = readFileSync(file, 'utf8')
      .replace("from 'node:test'", "from '" + mod + "'")
      .replaceAll('t.after(', 't.onTestFinished(')
      .replace(
        '.test-dist/rule-fixture.js',
        'test/rule-fixture.' + name + '.js'
      );
    if (file === spy) {
      const api = vite ? 'vi' : 'rs';
      writeFileSync(
        target,
        body
          .replace('import {test}', 'import {test,' + api + '}')
          .replace(
            "const reads = t.mock.method(program, 'getSourceFile');",
            'const reads = ' +
              api +
              ".spyOn(program, 'getSourceFile');\n    t.onTestFinished(() => { reads.mockRestore(); });"
          )
          .replaceAll('reads.mock.callCount()', 'reads.mock.calls.length')
      );
    } else writeFileSync(target, body);
    return target;
  }
  function probe(which, src) {
    const filename = controls + '/' + which + '.' + name + '.test.ts';
    writeFileSync(
      filename,
      "import {test} from '" +
        mod +
        "';\nimport assert from 'node:assert/strict';\n" +
        src +
        '\n'
    );
    return filename;
  }
  function check(group, paths, expected, workers = 1) {
    const args = node
      ? [
          '--test',
          '--test-reporter=spec',
          '--test-concurrency=' + workers,
          ...paths,
        ]
      : [
          vite
            ? 'node_modules/vitest/vitest.mjs'
            : 'node_modules/@rstest/core/bin/rstest.js',
          'run',
          '--pool',
          'forks',
          '--isolate',
          vite ? '--maxWorkers' : '--pool.maxWorkers',
          String(workers),
          '--reporter',
          'verbose',
          '--testTimeout',
          '30000',
          ...paths,
        ];
    const p = spawnSync(process.execPath, args, {
      env,
      timeout: 140000,
      encoding: 'utf8',
      maxBuffer: 8000000,
    });
    const log = p.stdout + '\n' + p.stderr;
    writeFileSync(out + group + '-' + name + '.log', log);
    const passed = node
      ? log.match(/pass (\d+)\n/)
      : log.match(/Tests\s+(\d+) passed/);
    const ok =
      expected === 0
        ? p.status === 1 &&
          log.includes(
            group === 'failure' ? 'intentional failure' : 'marker.js'
          )
        : p.status === 0 && Number(passed?.[1]) === expected;
    const result = {
      group,
      name,
      exit: p.status,
      ok,
      expected,
      passed: passed?.[1],
    };
    verdicts.push(result);
    writeFileSync(
      out + (process.argv[2] ?? 'controls') + '.json',
      JSON.stringify(verdicts, null, 2)
    );
    console.log(name, group, ok ? 'ok' : 'inspect', p.status);
    if (!ok) console.log(log.slice(-600));
  }
  const read = "test('reads value', () => assert.equal(answer,42));";
  const isolate =
    "test('isolated',()=>{assert.equal(Object.hasOwn(globalThis,'probe38'),false);Object.defineProperty(globalThis,'probe38',{value:1});});";
  if (process.argv[2] === 'large') {
    check('rules', cases.map(copy), 328, 4);
    check('cli', [copy(cli)], 24);
  } else {
    check(
      'helper',
      [probe('helper', "import {answer} from './src/marker.js';\n" + read)],
      node ? 0 : 1
    );
    check(
      'missing',
      [probe('missing', "import {answer} from './dist/marker.js';\n" + read)],
      0
    );
    check(
      'failure',
      [
        probe(
          'fail',
          "test('intentional failure',()=>assert.equal(1,2,'intentional failure'));"
        ),
      ],
      0
    );
    check('isolation', [probe('one', isolate), probe('two', isolate)], 2);
    check('spy', [copy(spy)], 3);
  }
}
if (!verdicts.every((r) => r.ok)) process.exitCode = 1;
