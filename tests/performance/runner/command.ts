import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {environment} from '../trials.js';
import {
  outputFormat,
  render,
  exitCode,
  type Report,
} from '../reporting/report.js';
import type {Scenario} from '../types.js';
import {execute} from './execute.js';
import {
  capture,
  changedFiles,
  endpoint,
  workload,
  type Endpoint,
} from './inputs.js';
import {withBuilds} from './revisions.js';
import {checkPairs} from './schedule.js';

function setup(...args: string[]) {
  execFileSync('pnpm', args, {stdio: ['ignore', 2, 2]});
}

type Mode = 'single' | 'compare';

function options() {
  return parseArgs({
    allowPositionals: true,
    options: {
      all: {type: 'boolean'},
      affected: {type: 'boolean'},
      list: {type: 'boolean'},
      json: {type: 'boolean'},
      format: {type: 'string'},
      verbose: {type: 'boolean'},
      help: {type: 'boolean'},
      base: {type: 'string'},
      head: {type: 'string'},
      pairs: {type: 'string'},
      'single-series': {type: 'boolean'},
      capture: {type: 'boolean'},
      prepare: {type: 'boolean'},
      build: {type: 'boolean'},
    },
  });
}

function describe({kind, id, revision}: Endpoint) {
  return {kind, id, revision};
}

async function drivers(root: string): Promise<readonly Scenario[]> {
  const file = pathToFileURL(join(root, 'tests/performance/registry.ts'));
  return (await import(file.href)).registry;
}

function find(items: readonly Scenario[], name: string) {
  const driver = items.find((item) => item.name === name);
  if (!driver) throw new Error('Missing workload in isolated build: ' + name);
  return driver;
}

async function measure(
  mode: Mode,
  report: Report,
  {values, positionals}: ReturnType<typeof options>
) {
  const comparison = mode === 'compare';
  if (
    !comparison &&
    (values.head !== undefined || values.pairs !== undefined)
  ) {
    throw new Error('--head and --pairs require perf:compare');
  }
  if (!comparison && values.base !== undefined && !values.affected) {
    throw new Error('Use --base with --affected or perf:compare');
  }

  if (values['single-series'] && !comparison)
    throw new Error('--single-series requires perf:compare');
  const pairs = Number(values.pairs ?? 6);
  if (comparison) checkPairs(pairs);
  const base =
    comparison || values.affected ? endpoint(values.base ?? 'main') : undefined;
  const head = endpoint(values.head);
  const changed =
    values.affected && base ? changedFiles(base, head) : undefined;
  report.inputs = {
    head: describe(head),
    ...(base && {base: describe(base)}),
    ...(comparison && {pairs}),
  };
  const {select} = await import('./selection.js');
  report.selection = select({names: positionals, all: values.all, changed});
  const selected = report.selection.filter((item) => item.selected);
  for (const item of report.selection) {
    if (!item.selected) {
      report.results[item.name] = {
        status: 'skipped',
        reason: item.reason,
        attempts: [],
      };
    }
  }
  if (values.list || !selected.length) return;

  if (values.prepare) setup('run', 'perf:setup');
  async function run(
    candidate: readonly Scenario[],
    baseline?: readonly Scenario[]
  ) {
    for (const [index, {name}] of selected.entries()) {
      const label = `[${index + 1}/${selected.length}] ${name}`;
      const progress =
        process.env.GITHUB_ACTIONS === 'true'
          ? (round: number, phase: string) =>
              console.error(`${label} attempt ${round} — ${phase}`)
          : undefined;
      console.error('Measuring', name);
      const start = performance.now();
      report.results[name] = await execute(
        find(candidate, name),
        baseline && find(baseline, name),
        pairs,
        progress,
        values['single-series']
      );
      if (progress) {
        const elapsed = ((performance.now() - start) / 1000).toFixed(1);
        console.error(
          `${label} — ${report.results[name].status} (${elapsed}s)`
        );
      }
    }
  }

  if (comparison && base) {
    await withBuilds(
      {base, head},
      selected.map((item) => item.product),
      async (builds) => {
        report.inputs = {...report.inputs, workload: builds.workload};
        const before = await drivers(builds.roots.base);
        const after = await drivers(builds.roots.head);
        await run(after, before);
      }
    );
  } else {
    if (values.prepare || values.build) setup('build');
    report.inputs = {...report.inputs, workload: workload()};
    await run((await import('../registry.js')).registry);
  }
}

async function historical(
  mode: Mode,
  {values, positionals}: ReturnType<typeof options>,
  report: Report
) {
  if (
    mode !== 'single' ||
    positionals.length !== 1 ||
    values.all ||
    values.affected ||
    values.head ||
    values.base ||
    values.pairs
  ) {
    throw new Error(
      'Run legacy-cli-compare separately with the pinned historical project'
    );
  }
  const name = 'legacy-cli-compare';
  report.selection = [
    {
      name,
      product: 'cli',
      workload: 'Pinned legacy and TS7 CLI controls',
      selected: true,
      reason: 'Explicit historical comparison',
    },
  ];
  report.inputs = {head: describe(endpoint()), fixture: 'legacy'};
  if (values.list) return;
  if (values.prepare || values.build) setup('build');
  const {compareLegacyCli} = await import('../legacy-cli-compare.js');
  const {samples, summary, observations} = compareLegacyCli(5);
  report.results[name] = {
    status: 'measured',
    reason: 'Historical controls passed',
    attempts: [{head: {samples, summary, observations}}],
  };
}

export async function command(mode: Mode) {
  const script =
    mode === 'compare'
      ? 'perf:compare'
      : process.argv.includes('--build')
        ? 'perf'
        : 'test:perf';
  const argv = process.argv
    .slice(2)
    .filter((arg) => arg !== '--prepare' && arg !== '--build');
  const report: Report = {
    schemaVersion: 2,
    command: ['pnpm', script, ...argv],
    selection: [],
    results: {},
  };
  let format = outputFormat(undefined, argv.includes('--json'));
  let verbose = false;
  try {
    const parsed = options();
    const {values, positionals} = parsed;
    format = outputFormat(values.format, values.json);
    verbose = !!values.verbose;
    if (values.help) {
      console.log(
        'pnpm ' +
          script +
          ' [--all | --affected | names...] [--base main] [--list] [--format json|markdown|terminal] [--verbose]'
      );
      console.log(
        'Redirected output defaults to JSON. --json is an alias for --format json.'
      );
      if (mode === 'compare')
        console.log(
          'Use --head <ref> and --pairs 6, --single-series to skip confirmation, or --capture to save the current product inputs.'
        );
      const {registry} = await import('../registry.js');
      console.log(registry.map((item) => item.name).join(', '));
      if (mode === 'single')
        console.log(
          'Manual historical study only — pnpm perf legacy-cli-compare'
        );
      return;
    }
    if (values.capture) {
      if (
        mode !== 'compare' ||
        argv.some((arg) => !['--capture', '--json'].includes(arg))
      ) {
        throw new Error('Use pnpm perf:compare --capture [--json] on its own');
      }
      const ref = capture();
      console.log(values.json ? JSON.stringify({ref}) : ref);
      return;
    }

    report.environment = environment();
    if (positionals.includes('legacy-cli-compare'))
      await historical(mode, parsed, report);
    else await measure(mode, report, parsed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    report.error = reason;
    for (const {name, selected} of report.selection) {
      if (selected && !report.results[name])
        report.results[name] = {status: 'failed', reason, attempts: []};
    }
  }

  console.log(render(report, format, verbose));
  process.exitCode = exitCode(report);
}
