import {Writable} from 'node:stream';
import {expect, test} from 'vitest';
import {publishStdout} from './output.js';

test('a rejected stdout write fails publication without retrying the report', async () => {
  const writes: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      writes.push(String(chunk));
      setImmediate(() => done(new Error('broken pipe')));
    },
  });

  await expect(publishStdout(stream, 'report\n')).rejects.toThrow(
    /stdout.*broken pipe/
  );
  expect(writes).toEqual(['report\n']);
});
