import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {test} from 'vitest';
import {prepareReferenceWorkspace} from '../../../tests/helpers/editor-acceptance.js';
import {createTestProject} from '../../../tests/project-builder.js';
import {checkReferenceApps} from '../../../tests/scenarios/reference-apps.js';

test('reference applications report their known findings and shared card changes', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  await prepareReferenceWorkspace(root);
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

  await checkReferenceApps(root);
});
