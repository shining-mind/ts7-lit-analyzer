import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// Native Preview requires a user-level SDK selection on the first launch.
// Only write to the development host's disposable profile.
const reference = 'tests/fixtures/reference/.vscode/settings.json';
const settings = JSON.parse(await readFile(reference, 'utf8'));
const sdk: unknown = settings['js/ts.tsdk.path'];
assert.equal(sdk, 'node_modules/typescript');
const user = join('.test-dist', 'f5', 'User');
await mkdir(user, {recursive: true});
await writeFile(
  join(user, 'settings.json'),
  JSON.stringify(
    {
      'js/ts.tsdk.path': sdk,
      'extensions.autoUpdate': 'off',
      'extensions.autoCheckUpdates': false,
    },
    null,
    2
  ) + '\n'
);
