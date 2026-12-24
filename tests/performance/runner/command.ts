import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {registry} from '../registry.js';
import {environment} from '../trials.js';
import {compareCli} from '../scenarios/cli.js';
import {printReport, exitCode, type Report} from '../reporting/report.js';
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
import {select} from './selection.js';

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
      help: {type: 'boolean'},
      base: {type: 'string'},
      head: {type: 'string'},
      pairs: {type: 'string'},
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
    for (const {name} of selected) {
      if (!values.json) console.error('Measuring', name);
      report.results[name] = await execute(
        find(candidate, name),
        baseline && find(baseline, name),
        pairs
      );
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
    await run(registry);
  }
}

function historical(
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
      'Run cli-compare separately with the pinned historical project'
    );
  }
  if (values.list) {
    console.log(
      values.json
        ? JSON.stringify({name: 'cli-compare', historical: true})
        : 'cli-compare (manual historical study)'
    );
    return;
  }
  if (values.prepare || values.build) setup('build');
  const result = compareCli(5);
  if (values.json)
    console.log(JSON.stringify({...report, results: {'cli-compare': result}}));
  else {
    console.table(result.summary);
    console.dir(result.observations, {depth: null});
  }
}

export async function command(mode: Mode) {
  const script = mode === 'single' ? 'test:perf' : 'perf:compare';
  const argv = process.argv
    .slice(2)
    .filter((arg) => arg !== '--prepare' && arg !== '--build');
  const report: Report = {
    command: ['pnpm', script, ...argv],
    selection: [],
    results: {},
  };
  const json = argv.includes('--json');
  try {
    const parsed = options();
    const {values, positionals} = parsed;
    if (values.help) {
      console.log(
        'pnpm ' +
          script +
          ' [--all | --affected | names...] [--base main] [--list] [--json]'
      );
      if (mode === 'compare')
        console.log(
          'Use --head <ref> and --pairs 6, or --capture to save the current product inputs.'
        );
      console.log(registry.map((item) => item.name).join(', '));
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
      console.log(json ? JSON.stringify({ref}) : ref);
      return;
    }

    report.environment = environment();
    if (positionals.includes('cli-compare'))
      return historical(mode, parsed, report);
    await measure(mode, report, parsed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    report.error = reason;
    for (const {name, selected} of report.selection) {
      if (selected && !report.results[name])
        report.results[name] = {status: 'failed', reason, attempts: []};
    }
  }

  printReport(report, json);
  process.exitCode = exitCode(report);
}
