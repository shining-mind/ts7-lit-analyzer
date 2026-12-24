import assert from 'node:assert/strict';
import {test, vi} from 'vitest';
import {providerSamples} from './editor/performance.js';

test('warm provider samples exclude the first call and both response checks', async () => {
  let now = 0;
  const checked: number[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const ok: typeof assert.ok = assert.ok;
  const presence = vi.spyOn(assert, 'ok').mockImplementation((value) => {
    now += 100;
    ok(value);
  });
  let calls = 0;
  const samples = await providerSamples(
    2,
    async () => {
      now += ++calls;
      return calls;
    },
    (value) => {
      now += 200;
      checked.push(value);
    }
  );
  assert.equal(presence.mock.calls.length, 3);
  assert.deepEqual(checked, [1, 2, 3]);
  assert.deepEqual(samples, [2, 3]);
});
