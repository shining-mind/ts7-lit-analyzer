import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {API} from 'typescript/async';
import {test} from 'vitest';
import {createTestProject} from './project-builder.js';

test('native plugin options keep extra keys only in the declaring JSON', async (t) => {
  const {root: cwd, write} = createTestProject(t.onTestFinished);
  write('check.ts', 'export {};');
  const name = 'ts7-lit-analyzer';
  const base = write(
    'node_modules/shared/tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        plugins: [{name, strict: true, customHtmlData: './names.json'}],
      },
    })
  );
  const file = write('tsconfig.json', JSON.stringify({extends: 'shared'}));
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
    const child = write(
      'child.json',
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
