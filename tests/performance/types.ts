import type {Scale, compareSizes} from './reporting/growth.js';
import type {Sample, Summary} from './statistics.js';

export type Product = 'core' | 'cli' | 'editor';
export type Side = 'base' | 'head';
export type Verdict = 'stable' | 'improved' | 'regression' | 'inconclusive';
export type Decision = {status: Verdict; reason: string};
export type CheckResult =
  | Decision
  | {
      status: 'measured' | 'failed' | 'skipped';
      reason: string;
    };

export type Observations = Record<string, unknown>;

/** A session owns all mutable inputs and returns only measurements of verified actions. */
export type Scenario = {
  name: string;
  product: Product;
  workload: string;
  sizes?: readonly Scale[];
  sample?: (index: number) => Sample | Promise<Sample>;
  observe?: () => Observations | Promise<Observations>;
  resources?: {
    collect: () => Observations | Promise<Observations>;
    metrics: (observation: Observations) => Record<string, number>;
  };
  verify?: (samples: Sample[], observations: Observations) => Summary;
};

export type Series = {
  resources?: Observations[];
  samples: Sample[];
  growth?: ReturnType<typeof compareSizes>;
  summary: Summary;
  observations: Observations;
};

export type Selection = Pick<Scenario, 'name' | 'product' | 'workload'> & {
  selected: boolean;
  reason: string;
};
