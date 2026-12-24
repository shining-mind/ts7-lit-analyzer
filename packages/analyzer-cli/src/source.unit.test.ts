import {expect, test} from 'vitest';
import {createTestProject} from '../../../tests/project-builder.js';
import {readSource} from './source.js';

test('maps UTF-16 offsets after a BOM and across mixed line endings', async ({
  onTestFinished,
}) => {
  const {write} = createTestProject(onTestFinished);
  const locate = await readSource(
    write('example.ts', '\uFEFFfirst\r\n🙂bad\u2028\tlast')
  );
  expect(locate({start: 9, end: 12})).toEqual({
    span: '2:3–2:6',
    excerpt: '🙂⟦bad⟧',
  });
  expect(locate({start: 14, end: 18})).toEqual({
    span: '3:2–3:6',
    excerpt: '\tlast\n\t^^^^',
  });
});

test('accepts a zero-width end position and rejects stale source offsets', async ({
  onTestFinished,
}) => {
  const {write} = createTestProject(onTestFinished);
  const locate = await readSource(write('example.ts', 'end'));
  expect(locate({start: 3, end: 3})).toEqual({
    span: '1:4–1:4',
    excerpt: 'end\n   ^',
  });
  for (const range of [
    {start: -1, end: 1},
    {start: 2, end: 1},
    {start: 1, end: 4},
  ]) {
    expect(() => locate(range)).toThrow('Invalid source range');
  }
});
