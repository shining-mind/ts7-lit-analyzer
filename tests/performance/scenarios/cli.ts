import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, symlinkSync, writeFileSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {
  driverImports,
  instrument,
  isolated,
  launch,
  resources,
  timing,
  json,
  type MemoryReport,
} from '../hosts.js';
import {largeProject} from '../large.js';
import type {Sample} from '../statistics.js';

const root = resolve(import.meta.dirname, '../../..');
const fixture = join(root, 'tests/fixtures/reference/apps/playground/inputs');
const referenceModules = join(root, 'tests/fixtures/reference/node_modules');
export const cliInput = 'src/incompatible-type-binding.ts';

// Two selected-project inputs plus the same number of unrelated roots as
// the historical helper tree. The dashboard loads the real Material graph.
export function prepareMaterialScope(cwd: string) {
  mkdirSync(join(cwd, 'src'), {recursive: true});
  for (const name of [
    'package.json',
    'tsconfig.json',
    cliInput,
    'src/counter-element.ts',
  ]) {
    copyFileSync(join(fixture, name), join(cwd, name));
  }
  symlinkSync(referenceModules, join(cwd, 'node_modules'), 'dir');
  const {options} = largeProject(26);
  for (const module of options.files) {
    writeFileSync(join(cwd, 'src', basename(module.fileName)), module.text);
  }
  return cwd;
}

export function prepareExplicitScope(
  dir: string,
  extraImport?: string,
  cwd = fixture
) {
  const config = join(dir, 'tsconfig.json');
  const files = [cliInput, 'src/counter-element.ts'].map((name) =>
    join(cwd, name)
  );
  if (extraImport) {
    if (cwd === fixture) {
      const modules = join(dir, 'node_modules');
      mkdirSync(join(modules, '@ts7-lit-analyzer'), {recursive: true});
      symlinkSync(join(referenceModules, 'lit'), join(modules, 'lit'), 'dir');
      symlinkSync(
        join(root, 'node_modules/typescript'),
        join(modules, 'typescript'),
        'dir'
      );
      symlinkSync(
        join(root, 'packages/analyzer-core'),
        join(modules, '@ts7-lit-analyzer/analyzer-core'),
        'dir'
      );
    } else {
      symlinkSync(join(cwd, 'node_modules'), join(dir, 'node_modules'), 'dir');
    }
    const extra = join(dir, 'unselected.ts');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({type: 'module'}));
    writeFileSync(extra, extraImport);
    files.push(extra);
  }
  writeFileSync(
    config,
    JSON.stringify({
      extends: join(cwd, 'tsconfig.json'),
      include: [],
      files,
    })
  );
  return config;
}

const scopes = ['minimal', 'configured', 'material'] as const;
type Scope = (typeof scopes)[number];

export function cliTrial(
  scope: Scope,
  mode: 'latency',
  options?: {extraImport?: string; cwd?: string}
): number;
export function cliTrial(
  scope: Scope,
  mode: 'counters',
  options?: {extraImport?: string; cwd?: string}
): ReturnType<typeof timing>;
export function cliTrial(
  scope: Scope,
  mode: 'memory',
  options?: {extraImport?: string; cwd?: string}
): MemoryReport;
export function cliTrial(
  scope: Scope,
  mode: 'latency' | 'counters' | 'memory',
  {extraImport, cwd: directory}: {extraImport?: string; cwd?: string} = {}
) {
  return isolated((dir) => {
    const cwd =
      directory ??
      (scope === 'material' ? prepareMaterialScope(join(dir, 'app')) : fixture);
    const pkg = join(root, 'packages/analyzer-cli');
    const bin = resolve(
      pkg,
      json<{bin: Record<string, string>}>(join(pkg, 'package.json')).bin[
        'ts7-lit-analyzer'
      ]
    );
    const args = [bin, '--format', 'list', '--no-color', cliInput];
    if (scope === 'minimal') {
      args.push('--project', prepareExplicitScope(dir, extraImport, cwd));
    }
    const env: NodeJS.ProcessEnv =
      mode === 'memory' ? instrument(dir) : {...process.env};
    if (mode === 'memory') {
      args.unshift(...driverImports(true));
    } else if (mode === 'counters') {
      env.TS_API_TIMING_DIR = dir;
    }
    const {elapsed, result} = launch(args, cwd, env, 1);
    assert.equal(result.stderr, '');
    assert.deepEqual(result.stdout.trimEnd().split(/\r?\n/), [
      `${cliInput}:6:4–6:9  error  Type '"bad"' is not assignable to 'number'.  (no-incompatible-type-binding)`,
      '',
      'Checked 1 file. 1 error.',
    ]);
    if (mode === 'memory') return resources(dir);
    if (mode === 'counters') return timing(dir, result.pid, 'spawn');
    return elapsed;
  });
}

export const scopeSources = {
  empty: 'export {};',
  typescript:
    "import type {Program} from 'typescript/async'; export type T = Program;",
  analyzerCore:
    "import type {AnalyzerConfig} from '@ts7-lit-analyzer/analyzer-core'; export type T = AnalyzerConfig;",
  lit: "import type {LitElement} from 'lit'; export type T = LitElement;",
};

// Vary only a third root, never the selected consumer.
export function cliScope(mode: 'latency'): Sample;
export function cliScope(
  mode: 'counters'
): Record<string, ReturnType<typeof timing>>;
export function cliScope(mode: 'counters' | 'latency') {
  return Object.fromEntries(
    Object.entries(scopeSources).map(([name, source]) => [
      name,
      mode === 'counters'
        ? cliTrial('minimal', 'counters', {extraImport: source})
        : [cliTrial('minimal', 'latency', {extraImport: source})],
    ])
  );
}

export function cliSample(index: number) {
  const sample: Sample = {};
  for (const scope of index % 2 ? scopes.toReversed() : scopes) {
    sample[scope] = [cliTrial(scope, 'latency')];
  }

  return Object.fromEntries(scopes.map((scope) => [scope, sample[scope]]));
}

export function cliObservations() {
  return Object.fromEntries(
    scopes.map((scope) => [
      scope,
      {
        client: cliTrial(scope, 'counters'),
        memory: cliTrial(scope, 'memory'),
      },
    ])
  );
}
