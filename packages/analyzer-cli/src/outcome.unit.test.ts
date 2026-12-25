import {expect, test} from 'vitest';
import {evaluatePolicy} from './outcome.js';

test('all applicable failures survive a completed file', () => {
  const totals = {errors: 1, warnings: 1, issues: 1};
  const errors = {kind: 'errors'};
  const budget = {kind: 'warning-budget', limit: 0};
  const coverage = {kind: 'incomplete'};
  expect(
    evaluatePolicy(totals, {maxWarnings: 0, failOnIncomplete: true})
  ).toEqual({
    ...totals,
    reasons: [errors, budget, coverage],
    status: 1,
  });

  expect(evaluatePolicy(totals, {maxWarnings: 0}).reasons).toEqual([
    errors,
    budget,
  ]);
  expect(
    evaluatePolicy(totals, {maxWarnings: 1, failOnIncomplete: true}).reasons
  ).toEqual([errors, coverage]);
  expect(evaluatePolicy(totals, {}).reasons).toEqual([errors]);
});

test('clean, incomplete and disabled checks keep the entire warning budget', () => {
  const clean = {errors: 0, warnings: 0, issues: 0};
  const policy = {maxWarnings: 0, failOnIncomplete: true} as const;
  expect(evaluatePolicy(clean, policy)).toEqual({
    ...clean,
    reasons: [],
    status: 0,
  });

  for (const input of ['disabled', {...clean, issues: 1}] as const) {
    const totals = input === 'disabled' ? clean : input;
    expect(evaluatePolicy(input, {maxWarnings: 0})).toEqual({
      ...totals,
      reasons: [],
      status: 0,
    });
    expect(evaluatePolicy(input, policy)).toEqual({
      ...totals,
      reasons: [{kind: 'incomplete'}],
      status: 1,
    });
  }
});
