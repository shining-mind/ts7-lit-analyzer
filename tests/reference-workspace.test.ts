import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'vitest';
import {createTestProject} from './project-builder.js';

const generator = join(import.meta.dirname, 'fixtures/editor-acceptance.mjs');

test('reference profiles preserve explicit sizes and isolated workspaces', (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const first = join(root, 'first');
  const second = join(root, 'second');
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [generator, ...args], {encoding: 'utf8'});

  for (const result of [
    run(first, '--profile', 'small'),
    run(second, '--size', '1', '--material'),
  ]) {
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  assert.equal(readdirSync(join(second, 'apps/search/src/catalog')).length, 1);
  assert.match(
    readFileSync(join(second, 'apps/search/src/filters.ts'), 'utf8'),
    /@material\/web\/all\.js/
  );
  const config = JSON.parse(
    readFileSync(join(first, 'apps/references/tsconfig.json'), 'utf8')
  );
  assert.deepEqual(config.references, [{path: '../../packages/reference'}]);
  const source = readFileSync(
    join(first, 'packages/reference/src/card.ts'),
    'utf8'
  );
  assert.match(source, /class Card<T>/);
  assert.match(source, /static styles = css/);
  assert.match(
    readFileSync(join(first, 'packages/reference/dist/card.d.ts.map'), 'utf8'),
    /card\.ts/
  );
  assert.match(
    readFileSync(join(first, 'apps/rules/base.json'), 'utf8'),
    /extends/
  );
  const other = join(second, 'apps/catalog/src/counter.ts');
  const original = readFileSync(other, 'utf8');
  writeFileSync(join(first, 'apps/catalog/src/counter.ts'), 'changed');
  assert.equal(readFileSync(other, 'utf8'), original);
  const packageFile = 'node_modules/lit/package.json';
  const otherPackage = readFileSync(join(second, packageFile), 'utf8');
  writeFileSync(join(first, packageFile), 'changed');
  assert.equal(readFileSync(join(second, packageFile), 'utf8'), otherPackage);
  assert.match(run(first, '--profile', 'small').stderr, /must be empty/);
  assert.match(
    run(join(root, 'bad'), '--profile', 'unknown').stderr,
    /Unknown reference profile/
  );
  assert.match(
    run(join(root, 'bad'), '--profile', 'small', '--size', '0').stderr,
    /mutually exclusive/
  );
}, 120_000);

test('reference profile sizes are stable', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import {referenceProfiles} from ${JSON.stringify(pathToFileURL(generator).href)}; console.log(JSON.stringify(referenceProfiles));`,
    ],
    {encoding: 'utf8'}
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    small: 0,
    standard: 250,
    large: 2000,
    stress: 10000,
  });
});
