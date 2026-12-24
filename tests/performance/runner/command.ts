import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {registry} from '../registry.js';
import {environment} from '../trials.js';
import {compareCli} from '../scenarios/cli.js';
import {execute} from './execute.js';
import {select} from './selection.js';
import {printReport, exitCode, type Report} from '../reporting/report.js';

function setup(...args: string[]) {
  execFileSync('pnpm', args, {stdio: ['ignore', 2, 2]});
}

function changedFiles(base: string) {
  const names = (args: string[]) =>
    execFileSync('git', args, {encoding: 'utf8'}).split('\0').filter(Boolean);
  return [
    ...names([
      'diff',
      '--no-renames',
      '--name-only',
      '-z',
      '--end-of-options',
      base,
      '--',
    ]),
    ...names(['ls-files', '--others', '--exclude-standard', '-z']),
  ];
}

export async function command() {
  const {values, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      all: {type: 'boolean'},
      affected: {type: 'boolean'},
      list: {type: 'boolean'},
      json: {type: 'boolean'},
      help: {type: 'boolean'},
      base: {type: 'string', default: 'main'},
      prepare: {type: 'boolean'},
      build: {type: 'boolean'},
    },
  });
  if (values.help) {
    console.log(
      'pnpm test:perf [--all | --affected | names...] [--base main] [--list] [--json]'
    );
    console.log(registry.map((item) => item.name).join(', '));
    return;
  }

  const report: Report = {
    command: [
      'pnpm',
      'test:perf',
      ...process.argv
        .slice(2)
        .filter((arg) => arg !== '--prepare' && arg !== '--build'),
    ],
    environment: environment(),
    selection: [],
    results: {},
  };
  try {
    if (positionals.includes('cli-compare')) {
      if (positionals.length !== 1 || values.all || values.affected)
        throw new Error(
          'Run cli-compare separately with the pinned historical project'
        );
      if (values.prepare || values.build) setup('build');
      const result = compareCli(5);
      if (values.json)
        console.log(
          JSON.stringify({...report, results: {'cli-compare': result}})
        );
      else {
        console.table(result.summary);
        console.dir(result.observations, {depth: null});
      }
      return;
    }
    const changed = values.affected ? changedFiles(values.base) : undefined;
    report.selection = select({names: positionals, all: values.all, changed});
    const selected = report.selection.filter((item) => item.selected);
    for (const item of report.selection) {
      if (!item.selected)
        report.results[item.name] = {
          status: 'skipped',
          reason: item.reason,
          attempts: [],
        };
    }
    if (!values.list && selected.length) {
      if (values.prepare) setup('run', 'perf:setup');
      if (values.prepare || values.build) setup('build');
      for (const {name} of selected) {
        if (!values.json) console.error('Measuring', name);
        const scenario = registry.find((item) => item.name === name)!;
        report.results[name] = await execute(scenario);
      }
    }
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error);
  }
  printReport(report, !!values.json);
  process.exitCode = exitCode(report);
}
