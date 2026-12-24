import assert from 'node:assert/strict';
import {linkSync, unlinkSync} from 'node:fs';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'vitest';
import * as cli from '@ts7-lit-analyzer/analyzer-cli';
import {selectFiles} from '../dist/selection.js';
import {fixture, tag, valid} from './project-fixture.js';

test('has no runtime module exports', () => {
  assert.deepEqual(Object.keys(cli), []);
});

test('selection handles all source extensions, orders once and prunes dependencies', async (t) => {
  const paths = ['js', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'mjs', 'cjs'].map(
    (ext) => 'views/input.' + ext
  );
  const cwd = await fixture(t, {
    ...Object.fromEntries(paths.map((path) => [path, ''])),
    'views/api.d.cts': '',
    'views/api.d.ts': '',
    'views/api.d.mts': '',
    'views/node_modules/excluded/path.ts': '',
    'views/.git/ignored.ts': '',
    'views/.hidden/node_modules/excluded/path.ts': '',
    'views/.hidden/.types.d.ts': '',
  });
  const calls: string[] = [];
  const files = await selectFiles(
    cwd,
    ['views', 'views/input.ts', 'views/**/*'],
    {
      async validateProjectSourceFile(file) {
        calls.push(file);
        return true;
      },
    }
  );
  assert.deepEqual(files, paths.map((path) => join(cwd, path)).sort());
  assert.deepEqual(calls, files);
});

test('the destination is checked again after the temporary file is written', async (t) => {
  const cwd = await fixture(t, {
    'views/a.ts': tag + valid,
    'result.txt': 'old',
  });
  const input = join(cwd, 'views/a.ts');
  const output = join(cwd, 'result.txt');
  const {ReportDestination} = await import('../dist/output.js');
  const destination = new ReportDestination(output);
  destination.protect(input);
  const pending = destination.publish('new');
  unlinkSync(output);
  linkSync(input, output);
  await assert.rejects(pending, /conflicts/);
  assert.equal(await readFile(output, 'utf8'), tag + valid);
  assert.equal(
    (await readdir(cwd)).some((name) => name.startsWith('.lit-')),
    false
  );
});
