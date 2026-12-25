import assert from 'node:assert/strict';

export type WorkEvent = (string | number)[];
export function verifyConsumerWork(
  {edit, warm}: {edit: {work: WorkEvent[]}; warm: WorkEvent[]},
  count: number
) {
  // Retries and warm work vary. Verify the evidence for the delivered generation.
  for (const entry of [...edit.work, ...warm]) {
    const [kind, file, generation] = entry;
    assert.ok(
      ['start', 'attempt', 'check', 'accepted', 'clear'].includes(String(kind))
    );
    assert.ok(typeof file === 'string' && file.length);
    if (kind === 'check' || kind === 'accepted')
      assert.ok(Number.isSafeInteger(generation));
  }
  const accepted = edit.work.findLast(([kind]) => kind === 'accepted');
  assert.ok(accepted, 'Missing accepted generation');
  for (let index = 0; index < count; index++) {
    const name = 'item' + index + '.ts';
    assert.ok(
      edit.work.some(
        ([kind, file, generation]) =>
          kind === 'check' && file === name && generation === accepted[2]
      ),
      'Missing current check for ' + name
    );
  }
}
