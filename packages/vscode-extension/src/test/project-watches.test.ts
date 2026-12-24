import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectWatches} from '../host/project-watches.js';

suite('Local supplemental observations', () => {
  test('two projects share an external directory over leaf replacement and release it', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-watch-')));
    const file = join(root, 'external.js');
    const next = join(root, 'next');
    const events: string[] = [];
    const watches = new ProjectWatches((name) => {
      // A platform can deliver the initial write after the subscription
      // starts. Identify distinct file versions instead of counting that
      // earlier notification as another announcement of the replacement.
      if (name === file) events.push(readFileSync(name, 'utf8'));
    });
    try {
      await writeFile(file, 'initial');
      const inputs = {
        sources: [],
        roots: [],
        references: [],
        extendedConfigs: [],
        metadataFiles: [file],
      };
      const a = watches.retain(inputs, []);
      const b = watches.retain(inputs, []);
      async function replace(text: string) {
        await writeFile(next, text);
        await rename(next, file);
        for (let i = 0; i < 100 && !events.includes(text); i++) await delay(20);
        assert.ok(events.includes(text), text);
        // Replay the second source of events for the same disk version.
        watches['send'](file, true);
        await delay(110);
      }
      await replace('first');
      a.dispose();
      await replace('second');
      b.dispose();
      await writeFile(next, 'released');
      await rename(next, file);
      await delay(110);
      assert.deepEqual(
        events.filter((event) => event !== 'initial'),
        ['first', 'second']
      );
    } finally {
      watches.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });
});
