import assert from 'node:assert/strict';

export type WorkEvent = (string | number)[];
export function verifyConsumerWork(
  {edit, warm}: {edit: {work: WorkEvent[]}; warm: WorkEvent[]},
  count: number
) {
  const events = (kind: string) =>
    edit.work.filter((entry) => entry[0] === kind);
  const checks = events('check');
  const files = Array.from(
    {length: count},
    (_, index) => 'item' + index + '.ts'
  );
  assert.deepEqual(checks.map((entry) => entry[1]).sort(), files);
  const accepted = events('accepted');
  assert.equal(accepted.length, 1, count + '-open accepted publications');
  assert.ok(Number.isInteger(accepted[0][2]));
  assert.ok(checks.every((entry) => entry[2] === accepted[0][2]));
  assert.equal(events('start').length, 1, count + '-open analysis starts');
  assert.ok(events('attempt').length > 0);
  assert.ok(
    !edit.work.some(([, file]) => file === 'control' || file === 'consumer.ts')
  );
  assert.deepEqual(warm, []);
}
