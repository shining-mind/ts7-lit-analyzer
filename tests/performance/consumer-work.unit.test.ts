import assert from 'node:assert/strict';
import {test} from 'vitest';
import {verifyConsumerWork, type WorkEvent} from './consumer-work.js';
import {editorConsumers} from './consumers.js';
import {execute} from './runner/execute.js';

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
  const verify = (events: WorkEvent[], warm: WorkEvent[] = []) =>
    verifyConsumerWork({edit: {work: events}, warm}, 1);
  verify(work);
  assert.throws(() => verify([]));
  assert.throws(() => verify(work.filter((entry) => entry !== check)));
  verify([...work, check]);
  verify([...work, ['start', 'control']]);
  assert.throws(() =>
    verify([...work.slice(0, -1), ['accepted', 'item0.ts', 3]])
  );
  verify(work, [check]);
  assert.throws(() => verify(work, [['check', 'item0.ts', 'invalid']]));
});

test('extra starts retain both consumer traces and still require provider evidence', async () => {
  const starts = [
    ['clear', 'item0.ts'],
    ['start', 'selection'],
    ['attempt', 'item0.ts'],
  ];
  const observations = {
    '1-open': {
      edit: {
        work: [
          ...starts,
          ...starts,
          ['check', 'item0.ts', 5],
          ['accepted', 'item0.ts', 5],
        ],
      },
      warm: [],
    },
    '4-open': {
      edit: {
        work: [
          ...starts,
          ...[0, 1, 2, 3].map((i) => ['check', 'item' + i + '.ts', 4]),
          ['accepted', 'item0.ts', 4],
        ],
      },
      warm: [],
    },
  };
  const result = await execute({
    ...editorConsumers,
    sample: () => ({
      '1-open.firstProblems': [10],
      '1-open.editToProblems': [5],
      '4-open.firstProblems': [20],
      '4-open.editToProblems': [15],
    }),
    observe: () => observations,
  });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /Missing provider observations/);
  assert.deepEqual(result.attempts[0].head.observations, observations);
  assert.equal(result.attempts[0].metrics, undefined);
});
