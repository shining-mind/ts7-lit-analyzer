import type {Sample} from '../statistics.js';
import type {Observations} from '../types.js';

type Control = {
  label: string;
  sample: () => Sample;
  observe: () => Observations;
};

/** Keep each fixed size visible and rotate its position between sessions. */
export function controls(variants: readonly Control[]) {
  return {
    sample(index: number) {
      const entries = index % 2 ? variants.toReversed() : variants;
      const results = new Map(entries.map((item) => [item, item.sample()]));
      const values: Sample = {};
      for (const variant of variants) {
        for (const [key, timings] of Object.entries(results.get(variant)!)) {
          values[variant.label + '.' + key] = timings;
        }
      }
      return values;
    },
    observe: () =>
      Object.fromEntries(variants.map((item) => [item.label, item.observe()])),
  };
}
