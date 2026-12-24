import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';

const repository = resolve(import.meta.dirname, '../..');
const cli = join(repository, 'packages/analyzer-cli/dist/bin.js');
const cardPath = 'packages/components/src/product-card.ts';

function analyze(workspace: string, app: string) {
  const start = performance.now();
  const result = spawnSync(
    process.execPath,
    [cli, '--format', 'list', '--no-color', 'src'],
    {
      cwd: join(workspace, 'apps', app),
      encoding: 'utf8',
      timeout: 30000,
    }
  );
  const elapsed = performance.now() - start;
  assert.ifError(result.error);
  assert.equal(result.stderr, '');
  return {
    elapsed,
    report: {status: result.status, output: result.stdout.trimEnd()},
  };
}

const catalogFinding = `src/main.ts:18:28–18:37  error  Type 'string[]' is not assignable to '("back" | "menu")[]'.  (no-incompatible-type-binding)`;
const catalogCoverage = `Incomplete coverage — 1 issue\n\nsrc/main.ts:20:9–20:71  issue  Cannot establish child semantics for ''.  (binding-type-unavailable)`;
const playgroundFinding = `src/main.ts:8:10–8:21  error  Boolean binding 'data-active' targets a non-boolean attribute.  (no-invalid-boolean-binding)`;

export async function checkReferenceApps(root: string) {
  const samples: Record<string, number[]> = {};
  function checkApp(workspace: string, app: string, state = 'before') {
    const {elapsed, report} = analyze(workspace, app);
    samples[app + '.' + state] = [elapsed];
    return report;
  }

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

  const card = join(root, cardPath);
  const original = await readFile(card, 'utf8');
  assert.equal(original.split('GenericCard<Product>').length, 2);
  await writeFile(
    card,
    original.replace('GenericCard<Product>', 'GenericCard<string>')
  );
  assert.deepEqual(checkApp(root, 'catalog', 'after'), {
    status: 1,
    output: `${catalogFinding}\nsrc/main.ts:27:16–27:20  error  Type 'Product' is not assignable to 'string | undefined'.  (no-incompatible-type-binding)\n\n${catalogCoverage}\n\nChecked 5 files. 2 errors.`,
  });
  assert.deepEqual(checkApp(root, 'offers', 'after'), {
    status: 1,
    output: `src/main.ts:17:10–17:14  error  Type 'Product' is not assignable to 'string | undefined'.  (no-incompatible-type-binding)\n\nChecked 1 file. 1 error.`,
  });
  assert.deepEqual(checkApp(root, 'playground', 'after'), playground);
  assert.equal(
    await readFile(
      join(repository, 'tests/fixtures/reference', cardPath),
      'utf8'
    ),
    original
  );

  return samples;
}
