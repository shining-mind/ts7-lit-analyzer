import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {test} from 'vitest';

test('packed artifacts install and run in a standalone fixture', () => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./installed-consumer.ts', import.meta.url))],
    {cwd: process.cwd(), encoding: 'utf8', timeout: 240_000}
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}, 240_000);
