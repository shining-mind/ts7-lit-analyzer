import assert from 'node:assert/strict';
import {test} from 'vitest';
import {createCommand} from '../dist/command.js';

test('infers the option names, format choices and positive color flag', () => {
  const options = createCommand().opts();
  const knownKeys: 'color' | 'project' | 'format' extends keyof typeof options
    ? true
    : false = true;
  const misspelled: 'colour' extends keyof typeof options ? true : false =
    false;
  const format: 'code' | 'list' | 'markdown' = options.format;
  const color: boolean = options.color;
  assert.ok(knownKeys && !misspelled);
  assert.equal(format, 'code');
  assert.equal(color, true);
});

test('passes variadic inputs and parsed options to the root action', async () => {
  let called = false;
  const command = createCommand().action((inputs, options) => {
    called = true;
    assert.deepEqual(inputs, ['src', 'views/*.ts']);
    assert.equal(options.color, false);
    assert.equal(options.format, 'list');
    assert.equal(options.project, 'app');
  });

  await command.parseAsync(
    ['src', '--project', 'app', 'views/*.ts', '--format', 'list', '--no-color'],
    {from: 'user'}
  );
  assert.ok(called);
});
