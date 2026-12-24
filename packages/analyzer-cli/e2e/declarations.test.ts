import assert from 'node:assert/strict';
import {setup} from '../../../tests/metadata-project.js';
import {test} from 'vitest';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

test('CLI retains the selected files, checker failures and incomplete coverage independently', async (t) => {
  const {check, app, cli, js, file, input} = await setup(t.onTestFinished, {
    count: 2,
    manifest: true,
  });
  const source = await input('<x-direct appearance="bad"></x-direct>');
  const second = join(app, 'view1.ts');
  await writeFile(second, source);
  await check('lazy', async ({result}) => {
    assert.equal(result.diagnostics[0].source, 'no-incompatible-type-binding');
    assert.equal(
      result.diagnostics[0].range.start,
      source.indexOf('appearance')
    );
  });
  const first = cli('view.ts', 'view1.ts');
  assert.equal(first.status, 1);
  assert.match(first.stdout, /Checked 2 files. 2 errors/);
  assert.equal(first.stdout, cli('view1.ts', 'view.ts').stdout);
  await writeFile(js, 'export class Base {}');
  const uncertain = cli('view.ts');
  assert.equal(uncertain.status, 0);
  assert.match(uncertain.stdout, /Incomplete coverage/);
  assert.doesNotMatch(uncertain.stdout, /no-unknown-attribute/);
  await writeFile(
    file,
    source.replace('appearance=', '.variant=${"bad"} appearance=')
  );
  const partial = cli('view.ts');
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /Incomplete coverage/);
  assert.match(partial.stdout, /no-incompatible-type-binding/);
  assert.equal(cli('missing.ts').status, 2);
});
