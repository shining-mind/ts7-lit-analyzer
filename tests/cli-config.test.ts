import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {API} from 'typescript/async';
import {test} from 'vitest';

test('native plugin options keep extra keys only in the declaring JSON', async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ts7-config-')));
  t.onTestFinished(() => rmSync(cwd, {recursive: true, force: true}));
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
