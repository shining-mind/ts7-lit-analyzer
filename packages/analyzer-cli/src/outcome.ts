import type {CliOptions} from './command.js';

type Policy = Pick<CliOptions, 'maxWarnings' | 'failOnIncomplete'>;
type Totals = {errors: number; warnings: number; issues: number};
type Failure =
  | {kind: 'errors'}
  | {kind: 'warning-budget'; limit: number}
  | {kind: 'incomplete'};

export type Outcome = Totals & {
  reasons: readonly Failure[];
  status: 0 | 1;
};

export function evaluatePolicy(
  input: Totals | 'disabled',
  {maxWarnings = -1, failOnIncomplete}: Policy
): Outcome {
  const totals =
    input === 'disabled' ? {errors: 0, warnings: 0, issues: 0} : input;
  const reasons: Failure[] = [];
  if (totals.errors > 0) {
    reasons.push({kind: 'errors'});
  }

  if (maxWarnings >= 0 && totals.warnings > maxWarnings) {
    reasons.push({kind: 'warning-budget', limit: maxWarnings});
  }

  if (failOnIncomplete && (input === 'disabled' || totals.issues > 0)) {
    reasons.push({kind: 'incomplete'});
  }

  return {...totals, reasons, status: reasons.length ? 1 : 0};
}

export function describeFailure(reason: Failure): string {
  switch (reason.kind) {
    case 'errors':
      return 'errors';
    case 'warning-budget':
      return `Warning budget exceeded (--max-warnings ${reason.limit})`;
    case 'incomplete':
      return 'Incomplete coverage (--fail-on-incomplete)';
  }
}
