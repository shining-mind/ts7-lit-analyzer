import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyConsumerWork} from './consumer-work.mjs';

test('consumer observations distinguish attempts, passes and accepted generations', () => {
  const check = ['check', 'item0.ts', 2];
  const attempt = ['attempt', 'item0.ts'];
  const work = [
    ['start', 'selection'],
    attempt,
    attempt,
    check,
    ['accepted', 'item0.ts', 2],
  ];
  const verify = (events, warm = []) =>
    verifyConsumerWork({edit: {work: events}, warm}, 1);
  verify(work);
  assert.throws(() => verify([]));
  assert.throws(() => verify(work.filter((entry) => entry !== check)));
  assert.throws(() => verify([...work, check]));
  assert.throws(() => verify([...work, ['start', 'control']]));
  assert.throws(() =>
    verify([...work.slice(0, -1), ['accepted', 'item0.ts', 3]])
  );
  assert.throws(() => verify(work, [check]));
});
