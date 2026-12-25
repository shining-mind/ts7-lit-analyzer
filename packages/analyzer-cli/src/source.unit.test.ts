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
  const first = locate({start: 9, end: 12});
  expect(first).toMatchObject({start: '2:3', end: '2:6'});
  expect(first.excerpt(String)).toBe('\t🙂⟦bad⟧');
  const second = locate({start: 14, end: 18});
  expect(second).toMatchObject({start: '3:2', end: '3:6'});
  expect(second.excerpt(String)).toBe('\tlast\n\t^^^^');
});

test('uses one tab for the excerpt and carets without moving the original range', async ({
  onTestFinished,
}) => {
  const {write} = createTestProject(onTestFinished);
  const padding = '\t  '.repeat(40);
  const locate = await readSource(
    write('nested.ts', padding + '.items = [1,  2]\n  tag\t.value')
  );
  const field = locate({start: padding.length + 1, end: padding.length + 6});
  expect(field).toMatchObject({start: '1:122', end: '1:127'});
  expect(field.excerpt(String)).toBe('\t.items = [1,  2]\n\t ^^^^^');

  const start = padding.length + '.items = [1,  2]\n  tag\t.'.length;
  const nested = locate({start, end: start + 5});
  expect(nested.excerpt(String)).toBe('\ttag\t.value\n\t   \t ^^^^^');
});

test('accepts a zero-width end position and rejects stale source offsets', async ({
  onTestFinished,
}) => {
  const {write} = createTestProject(onTestFinished);
  const locate = await readSource(write('example.ts', 'end'));
  const last = locate({start: 3, end: 3});
  expect(last).toMatchObject({start: '1:4', end: '1:4'});
  expect(last.excerpt(String)).toBe('\tend\n\t   ^');
  for (const range of [
    {start: -1, end: 1},
    {start: 2, end: 1},
    {start: 1, end: 4},
  ]) {
    expect(() => locate(range)).toThrow('Invalid source range');
  }
});
