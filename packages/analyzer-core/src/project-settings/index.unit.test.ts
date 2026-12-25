import {expect, test} from 'vitest';
import {ruleLevel, ruleProfile} from './index.js';

const id = 'no-unknown-event';

test('project levels accept scalars and a single enclosing array', () => {
  for (const [values, level] of [
    [[false, 0, 'off'], 'off'],
    [[true, 1, 'on', 'warning', 'warn'], 'warn'],
    [[2, 'error'], 'error'],
  ] as const) {
    for (const value of values) {
      for (const input of [value, [value]]) {
        expect(ruleLevel(id, input)).toBe(level);
        expect(
          ruleProfile({
            strict: true,
            checkUnknownEvents: true,
            rules: {[id]: input},
          })
        ).toEqual({
          strict: true,
          rules: {[id]: level},
        });
      }
    }
  }
});

test('saved settings reject textual primitives and malformed arrays', () => {
  const tokens = ['false', 'true', '0', '1', '2'];
  const invalid = [
    ...tokens,
    ...tokens.map((token) => [token]),
    [],
    [[2]],
    [1, {}],
    null,
    3,
  ];

  for (const value of invalid) {
    const error = 'Invalid level for rules.' + id;
    expect(() => ruleLevel(id, value)).toThrow(error);
    expect(() =>
      ruleProfile({rules: {'no-unknown-tag-name': 2, [id]: value}})
    ).toThrow(error);
  }
});
