import {median, p95, pairedDeltas} from '../statistics.js';
import type {Decision, Product, Series, Verdict} from '../types.js';

type Delta = ReturnType<typeof pairedDeltas>[string];
type Metric = Decision &
  Delta & {
    minimumMs: number;
    tailMs: number | null;
    tailPercent: number | null;
  };

export type Assessment = Record<string, Metric>;

const agreementFraction = 0.75;

function threshold(product: Product, name: string) {
  // Size labels such as "4-open" describe the setup for every operation.
  const operation = name.slice(name.lastIndexOf('.') + 1);
  if (product === 'cli' || /cold|create|first|open|launch/i.test(operation))
    return 5;
  return product === 'editor' ? 1 : 0.1;
}

function significant(
  ms: number,
  percent: number | null,
  floor: number,
  tolerance: number
) {
  return percent !== null &&
    Math.abs(ms) >= floor &&
    Math.abs(percent) >= tolerance
    ? Math.sign(ms)
    : 0;
}

export function timingSignals(
  metric: Delta & Pick<Metric, 'minimumMs' | 'tailMs' | 'tailPercent'>
) {
  return {
    center: significant(
      metric.deltaMs,
      metric.deltaPercent,
      metric.minimumMs,
      15
    ),
    tail: significant(
      metric.tailMs ?? 0,
      metric.tailPercent,
      metric.minimumMs,
      25
    ),
  };
}

/** One vote per fresh process pair, regardless of the number of warm operations. */
export function assess(
  product: Product,
  base: Series,
  head: Series
): Assessment {
  const changes = pairedDeltas(base.samples, head.samples);
  const assessment: Assessment = {};

  for (const [name, change] of Object.entries(changes)) {
    const before = base.summary[name];
    const after = head.summary[name];
    const minimumMs = threshold(product, name);
    const tailMs =
      before.p95Ms === undefined || after.p95Ms === undefined
        ? null
        : after.p95Ms - before.p95Ms;
    const tailPercent =
      before.p95Ms && tailMs !== null ? (100 * tailMs) / before.p95Ms : null;
    const {center, tail} = timingSignals({
      ...change,
      minimumMs,
      tailMs,
      tailPercent,
    });
    const noisy = [before, after].some(
      (value) => value.madMs > Math.max(minimumMs, value.medianMs * 0.15)
    );
    const differences = base.samples.map(
      (sample, index) =>
        median(head.samples[index][name]) - median(sample[name])
    );
    const agreement =
      differences.filter((value) => Math.sign(value) === center).length /
      differences.length;
    const decision = (status: Verdict, reason: string) => {
      assessment[name] = {
        ...change,
        minimumMs,
        tailMs,
        tailPercent,
        status,
        reason,
      };
    };

    if (differences.length < 4 || change.deltaPercent === null) {
      decision(
        'inconclusive',
        'Need at least four pairs and positive baseline times'
      );
    } else if (noisy || (center && agreement < agreementFraction)) {
      decision(
        'inconclusive',
        'High dispersion or inconsistent pair direction'
      );
    } else if (tail && center && tail !== center) {
      decision('inconclusive', 'Median and p95 move in opposite directions');
    } else if (center || tail) {
      decision(
        (center || tail) > 0 ? 'regression' : 'improved',
        center
          ? 'Paired median crossed both thresholds'
          : 'Pooled p95 crossed both thresholds'
      );
    } else {
      decision('stable', 'Within absolute or relative tolerance');
    }
  }

  return assessment;
}

export function needsRepeat(
  assessment: Record<string, Decision>,
  pairs: number
) {
  return (
    pairs >= 4 &&
    Object.values(assessment).some((metric) => metric.status !== 'stable')
  );
}

/** One vote per independent session pair. Below 20 repeats p95 is the maximum. */
export function tailSupport(
  base: Series,
  head: Series,
  name: string,
  direction: number
) {
  const pairs = base.samples.length;
  const repeats = base.samples[0][name].length;
  if (repeats < 20) {
    return {repeats, pairs, agreeing: null};
  }

  const agreeing = base.samples.filter((sample, index) => {
    const difference = p95(head.samples[index][name]) - p95(sample[name]);
    return Math.sign(difference) === direction;
  }).length;
  return {repeats, pairs, agreeing};
}

export function confirm(statuses: Verdict[]): Verdict {
  if (
    !statuses.length ||
    !statuses.every((status) => status === statuses[0]) ||
    (statuses.length === 1 && statuses[0] !== 'stable')
  ) {
    return 'inconclusive';
  }
  return statuses[0];
}

type TimingRound = {base?: Series; head: Series; metrics?: Assessment};

/** Preserve raw series signals. Only the same statistic can confirm a direction. */
export function timingVerdicts(rounds: readonly TimingRound[]): Verdict[] {
  return Object.keys(rounds[0].metrics ?? {}).map((name) => {
    const status = confirm(
      rounds.map(({metrics}) => metrics?.[name]?.status ?? 'inconclusive')
    );
    if (status !== 'regression' && status !== 'improved') {
      return status;
    }

    const signals = rounds.map(({metrics}) => timingSignals(metrics![name]));
    if (signals.every(({center}) => center)) {
      return status;
    }

    const supported = rounds.every(({base, head}, index) => {
      const {tail} = signals[index];
      if (!base || !tail) {
        return false;
      }
      const {agreeing, pairs} = tailSupport(base, head, name, tail);
      return agreeing !== null && agreeing >= pairs * agreementFraction;
    });
    return supported ? status : 'inconclusive';
  });
}

export function classify(decisions: Verdict[]): Decision {
  if (!decisions.length) {
    return {status: 'inconclusive', reason: 'No comparable timing samples'};
  }

  if (decisions.includes('regression'))
    return {
      status: 'regression',
      reason: 'Repeated slowdown in the same operation',
    };
  if (decisions.includes('inconclusive'))
    return {
      status: 'inconclusive',
      reason:
        'Insufficient, dispersed or conflicting evidence across pairs or series',
    };
  if (decisions.includes('improved'))
    return {
      status: 'improved',
      reason: 'Repeated speedup with no unresolved slowdown',
    };
  return {status: 'stable', reason: 'All operations within tolerance'};
}
