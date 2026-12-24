import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {test} from 'vitest';
import {createTestProject} from './project-builder.js';

const generator = join(import.meta.dirname, 'helpers/editor-acceptance.ts');
const reference = join(import.meta.dirname, 'fixtures/reference');

test('offline copies isolate sources, linked packages and pinned dependencies', (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const first = join(root, 'first');
  const second = join(root, 'second');
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx/esm', generator, ...args], {
      encoding: 'utf8',
    });

  for (const result of [run(first), run(second, '--size', '1', '--material')]) {
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  assert.equal(
    readdirSync(join(second, 'apps/playground/search/src/catalog')).length,
    1
  );
  assert.match(
    readFileSync(join(second, 'apps/playground/search/src/filters.ts'), 'utf8'),
    /@material\/web\/all\.js/
  );
  assert.ok(!existsSync(join(first, 'cases')));
  const optional = 'apps/playground/search/optional';
  const filters = readdirSync(join(first, optional)).sort();
  assert.deepEqual(filters, [
    'availability-filter.ts',
    'brand-filter.ts',
    'category-filter.ts',
    'delivery-filter.ts',
    'price-filter.ts',
    'rating-filter.ts',
  ]);
  for (const file of filters) {
    const tag = 'x-' + file.slice(0, -3);
    const source = readFileSync(join(first, optional, file), 'utf8');
    assert.ok(source.includes(`customElements.define('${tag}',`), file);
  }
  const config = JSON.parse(
    readFileSync(join(first, 'apps/references/tsconfig.json'), 'utf8')
  );
  assert.deepEqual(config.references, [{path: '../../packages/ui'}]);
  assert.match(
    readFileSync(join(first, 'packages/ui/dist/index.d.ts.map'), 'utf8'),
    /index\.ts/
  );
  const ui = join(first, 'packages/ui');
  const manifest = JSON.parse(
    readFileSync(join(ui, 'custom-elements.json'), 'utf8')
  );
  for (const tag of ['shop-action', 'shop-navigation']) {
    const modulePath = `dist/components/${tag}/${tag}.js`;
    const entry = manifest.modules.find(
      (item: {path: string}) => item.path === modulePath
    );
    assert.equal(entry?.declarations[0].tagName, tag);
    assert.equal(entry.exports[0].declaration.module, modulePath);
    const mapPath = join(ui, modulePath.replace(/\.js$/, '.d.ts.map'));
    const map = JSON.parse(readFileSync(mapPath, 'utf8'));
    assert.equal(
      resolve(dirname(mapPath), map.sources[0]),
      join(ui, 'src/components', tag, tag + '.ts')
    );
  }
  assert.match(
    readFileSync(join(first, 'apps/playground/rules/base.json'), 'utf8'),
    /extends/
  );
  for (const path of [
    'apps/catalog/src/counter.ts',
    'apps/catalog/node_modules/@shop/ui/dist/index.d.ts',
    'apps/catalog/node_modules/@shop/ui/dist/components/shop-action/shop-action.d.ts',
    'node_modules/lit/package.json',
    'node_modules/@material/web/package.json',
    'node_modules/@demo/headless/dist/base.js',
  ]) {
    const read = (dir: string) => readFileSync(join(dir, path), 'utf8');
    const original = read(reference);
    assert.equal(read(first), original);
    assert.equal(read(second), original);
    writeFileSync(join(first, path), 'first edit');
    assert.equal(read(second), original);
    writeFileSync(join(second, path), 'second edit');
    assert.equal(read(first), 'first edit');
    assert.equal(read(reference), original);
  }
  assert.match(run(first).stderr, /must be empty/);
  assert.equal(
    readFileSync(join(first, 'apps/catalog/src/counter.ts'), 'utf8'),
    'first edit'
  );
  for (const invalid of ['-1', '1.1', '10001', 'NaN']) {
    assert.match(
      run(join(root, 'bad'), '--size=' + invalid).stderr,
      /Expected --size/
    );
  }
});
