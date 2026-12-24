import assert from 'node:assert/strict';
import type {ProviderPoint} from './editor/performance.js';

export function verifyProviders(
  data: unknown,
  expected: Record<string, number>
) {
  assert.ok(Array.isArray(data), 'Missing provider observations');
  const remaining = new Map(Object.entries(expected));
  const ids = new Set<number>();
  for (const point of data as ProviderPoint[]) {
    const {
      operation,
      id,
      kind,
      version,
      offset,
      file,
      outcome,
      waitingMs,
      executionMs,
    } = point;
    const count = remaining.get(operation);
    assert.ok(count && count > 0, 'Unexpected provider operation ' + operation);
    remaining.set(operation, count - 1);
    assert.ok(
      Number.isSafeInteger(id) && id > 0 && !ids.has(id),
      'Invalid or duplicate request ID'
    );
    ids.add(id);
    assert.ok(
      Number.isSafeInteger(version) &&
        version > 0 &&
        Number.isSafeInteger(offset) &&
        offset >= 0
    );
    assert.ok(typeof file === 'string' && file.length > 0);
    const expectedKind = operation.startsWith('hover')
      ? 'hover'
      : operation.startsWith('definition') || operation.endsWith('F12')
        ? 'definition'
        : 'completion';
    assert.equal(
      kind,
      expectedKind,
      'Unexpected provider kind for ' + operation
    );
    assert.equal(outcome, 'returned', operation);
    assert.ok(!('holdMs' in point), 'Artificial hold');
    for (const value of [waitingMs, executionMs])
      assert.ok(
        Number.isFinite(value) && value >= 0,
        'Missing provider duration for ' + operation
      );
  }
  for (const [operation, count] of remaining)
    assert.equal(count, 0, 'Missing provider observation for ' + operation);
}
