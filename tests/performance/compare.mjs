import {parseArgs} from 'node:util';
import {commit, withBuilds} from './revisions.mjs';
import {pairedDeltas, summarize} from './statistics.mjs';
import {environment, scenarios, trial} from './trials.mjs';

function checkPairs(pairs) {
  if (!Number.isSafeInteger(pairs) || pairs < 2 || pairs % 2 !== 0) {
    throw new Error('--pairs must be an even integer of at least 2');
  }
}

export function compare(scenario, pairs, run) {
  checkPairs(pairs);
  const samples = {base: [], head: []};
  for (let index = 0; index < pairs; index++) {
    const order = index % 2 ? ['head', 'base'] : ['base', 'head'];
    for (const side of order) {
      samples[side].push(run(side, false, index));
    }
  }

  const summary = {
    base: summarize(samples.base),
    head: summarize(samples.head),
  };
  const changes = pairedDeltas(samples.base, samples.head);
  const counters = {};
  if (scenario !== 'parser') {
    for (const side of ['base', 'head']) {
      counters[side] = run(side, true, 0);
    }
  }

  return {summary, changes, counters, samples};
}

export function print({summary, changes, counters}) {
  const round = (n) => (n == null ? null : +n.toFixed(4));
  console.table(
    Object.entries(changes).map(([operation, change]) => {
      const a = summary.base[operation];
      const b = summary.head[operation];
      return {
        operation,
        baseMs: round(a.medianMs),
        headMs: round(b.medianMs),
        pairedMs: round(change.deltaMs),
        'paired%': round(change.deltaPercent),
        baseMAD: round(a.madMs),
        headMAD: round(b.madMs),
        baseP95: round(a.p95Ms),
        headP95: round(b.p95Ms),
      };
    })
  );

  if (counters.base) {
    console.table(
      Object.entries(counters.base).map(([operation, before]) => {
        const after = counters.head[operation];
        return {
          operation,
          ...Object.fromEntries(
            Object.keys(before).map((key) => [
              key,
              `${before[key]} → ${after[key]}`,
            ])
          ),
        };
      })
    );
  }
}

function main() {
  const {values, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      base: {type: 'string', default: 'main'},
      head: {type: 'string'},
      pairs: {type: 'string', default: '6'},
      json: {type: 'boolean'},
      help: {type: 'boolean'},
    },
  });
  const selected = positionals.length ? [...new Set(positionals)] : scenarios;
  if (values.help) {
    console.log(
      'pnpm perf:compare [--base main] [--head <ref>] [--pairs 6] [--json] [scenarios...]'
    );
    console.log(
      'Head defaults to the working tree. Scenarios:',
      scenarios.join(', ')
    );
    return;
  }

  for (const name of selected) {
    if (!scenarios.includes(name)) {
      throw new Error(
        `Unknown comparison scenario '${name}'. Choose from ${scenarios.join(', ')}`
      );
    }
  }

  const pairs = Number(values.pairs);
  checkPairs(pairs);
  const base = commit(values.base);
  const head = values.head === undefined ? undefined : commit(values.head);
  const metadata = {
    ...environment(),
    base,
    head: head ?? 'working tree',
    pairs,
  };
  if (!values.json) {
    console.log(metadata);
  }

  const results = {};
  withBuilds(base, head, (paths) => {
    for (const scenario of selected) {
      if (!values.json) {
        console.log(scenario);
      }

      results[scenario] = compare(scenario, pairs, (side, counters, index) =>
        trial(scenario, counters, index, paths[side])
      );

      if (!values.json) {
        print(results[scenario]);
      }
    }
  });

  if (values.json) {
    console.log(JSON.stringify({environment: metadata, results}));
  }
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
