import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {test} from 'vitest';

for (const name of [
  'analyzer-core',
  'cem-analyzer-ts7',
  'analyzer-cli',
  'vscode-extension',
]) {
  test(`${name} exposes its built entry point`, async () => {
    const manifest = JSON.parse(
      await readFile(
        new URL(`../packages/${name}/package.json`, import.meta.url),
        'utf8'
      )
    );
    const entry = manifest.exports['.'];
    const entryUrl = new URL(
      `../packages/${name}/${entry.import}`,
      import.meta.url
    ).href;
    execFileSync(process.execPath, [
      join(import.meta.dirname, 'load-entry.ts'),
      name,
      entryUrl,
    ]);
    assert.ok(
      (
        await readFile(
          new URL(`../packages/${name}/${entry.types}`, import.meta.url)
        )
      ).length > 0
    );
  });
}
