import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {test} from 'vitest';
import {prepareReferenceWorkspace} from '../../../tests/helpers/editor-acceptance.js';
import {createTestProject} from '../../../tests/project-builder.js';

const repository = resolve(import.meta.dirname, '../../..');
const cli = join(repository, 'packages/analyzer-cli/dist/bin.js');
const cardPath = 'packages/components/src/product-card.ts';

function checkApp(workspace: string, app: string) {
  const result = spawnSync(
    process.execPath,
    [cli, '--format', 'list', '--no-color', 'src'],
    {
      cwd: join(workspace, 'apps', app),
      encoding: 'utf8',
      timeout: 30000,
    }
  );
  assert.ifError(result.error);
  assert.equal(result.stderr, '');
  return {status: result.status, output: result.stdout.trimEnd()};
}

const catalogFinding = `src/main.ts:18:28–18:37  error  Type 'string[]' is not assignable to '("back" | "menu")[]'.  (no-incompatible-type-binding)`;
const catalogCoverage = `Incomplete coverage — 1 issue\n\nsrc/main.ts:20:9–20:71  issue  Cannot establish child semantics for ''.  (binding-type-unavailable)`;
const playgroundFinding = `src/main.ts:8:10–8:21  error  Boolean binding 'data-active' targets a non-boolean attribute.  (no-invalid-boolean-binding)`;

test('reference applications report their known findings and shared card changes', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  await prepareReferenceWorkspace(root);
  const catalog = checkApp(root, 'catalog');
  const offers = checkApp(root, 'offers');
  const playground = checkApp(root, 'playground');
  assert.deepEqual(catalog, {
    status: 1,
    output: `${catalogFinding}\n\n${catalogCoverage}\n\nChecked 5 files. 1 error.`,
  });
  assert.deepEqual(offers, {status: 0, output: 'Checked 1 file. 0 errors.'});
  assert.deepEqual(playground, {
    status: 1,
    output: `${playgroundFinding}\n\nChecked 1 file. 1 error.`,
  });

  const membership = spawnSync(
    join(root, 'node_modules/.bin/tsc'),
    ['-p', 'apps/playground', '--listFiles', '--noEmit'],
    {cwd: root, encoding: 'utf8', timeout: 30000}
  );
  assert.ifError(membership.error);
  assert.equal(membership.status, 0, membership.stderr);
  assert.ok(membership.stdout.includes('apps/playground/src/main.ts'));
  assert.ok(
    !membership.stdout.includes('packages/components/src/product-card.ts')
  );

  const card = join(root, cardPath);
  const original = await readFile(card, 'utf8');
  assert.equal(original.split('GenericCard<Product>').length, 2);
  await writeFile(
    card,
    original.replace('GenericCard<Product>', 'GenericCard<string>')
  );
  assert.deepEqual(checkApp(root, 'catalog'), {
    status: 1,
    output: `${catalogFinding}\nsrc/main.ts:27:16–27:20  error  Type 'Product' is not assignable to 'string | undefined'.  (no-incompatible-type-binding)\n\n${catalogCoverage}\n\nChecked 5 files. 2 errors.`,
  });
  assert.deepEqual(checkApp(root, 'offers'), {
    status: 1,
    output: `src/main.ts:17:10–17:14  error  Type 'Product' is not assignable to 'string | undefined'.  (no-incompatible-type-binding)\n\nChecked 1 file. 1 error.`,
  });
  assert.deepEqual(checkApp(root, 'playground'), playground);
  assert.equal(
    await readFile(
      join(repository, 'tests/fixtures/reference', cardPath),
      'utf8'
    ),
    original
  );
});
