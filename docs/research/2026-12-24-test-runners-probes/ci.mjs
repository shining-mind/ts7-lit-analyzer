import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {writeFileSync, readFileSync} from 'node:fs';

const dir = '.test-dist/experiment/';
const env = {...process.env, NO_COLOR: '1', CI: '1'};
delete env.FORCE_COLOR;
for (const name of ['node', 'vitest', 'rstest']) {
  const node = name === 'node';
  const vite = name === 'vitest';
  for (const expected of [0, 1]) {
    const file =
      expected === 0
        ? 'packages/analyzer-core/test/registry' +
          (node ? '' : '.' + name) +
          '.test.ts'
        : 'runner-controls/fail.' + name + '.test.ts';
    const out = dir + name + '-' + expected;
    if (name === 'rstest') {
      writeFileSync(
        out + '.config.mjs',
        'export default ' +
          JSON.stringify({reporters: [['junit', {outputPath: out + '.xml'}]]}) +
          ';\n'
      );
    }
    const args = node
      ? ['--test', '--test-reporter=junit', file]
      : [
          vite
            ? 'node_modules/vitest/vitest.mjs'
            : 'node_modules/@rstest/core/bin/rstest.js',
          'run',
          ...(vite
            ? ['--reporter', 'junit', '--outputFile', out + '.xml']
            : ['--config', out + '.config.mjs']),
          file,
        ];
    const result = spawnSync(process.execPath, args, {
      env,
      encoding: 'utf8',
      timeout: 30000,
    });
    if (node) writeFileSync(out + '.xml', result.stdout);
    const xml = readFileSync(out + '.xml', 'utf8');
    writeFileSync(out + '.stderr', result.stderr);
    console.log(name, expected, result.status, xml.slice(0, 100));
    assert.equal(result.status, expected);
    assert.ok(xml.startsWith('<?xml'));
    assert.equal(xml.match(/<testcase\b/g)?.length, expected === 0 ? 12 : 1);
    assert.equal(/<failure\b/.test(xml), expected === 1);
  }
}
