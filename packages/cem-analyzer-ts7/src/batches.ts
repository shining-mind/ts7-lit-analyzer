/**
 * Queue independent queries together so the TS7 client can coalesce them.
 * Drain the whole group before surfacing a failure to the snapshot owner.
 */
export async function mapInBatches<Input, Output>(
  items: readonly Input[],
  batchSize: number,
  collect: (item: Input, index: number) => Promise<Output>
): Promise<Output[]> {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new RangeError('Batch size must be a positive integer');
  }

  const results: Output[] = [];
  for (let start = 0; start < items.length; start += batchSize) {
    const group = items.slice(start, start + batchSize);
    const settled = await Promise.allSettled(
      group.map(async (item, index) => collect(item, start + index))
    );

    for (const result of settled) {
      if (result.status === 'rejected') {
        throw result.reason;
      }

      results.push(result.value);
    }
  }

  return results;
}
