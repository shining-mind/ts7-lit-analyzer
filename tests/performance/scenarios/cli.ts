import assert from 'node:assert/strict';
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, dirname, join, resolve} from 'node:path';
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
import {summarize, type Sample} from '../statistics.js';

const root = resolve(import.meta.dirname, '../../..');
const fixture = join(root, 'tests/fixtures/reference/apps/playground/inputs');
const referenceModules = join(root, 'tests/fixtures/reference/node_modules');
const legacyFixture = join(root, 'tests/fixtures/legacy');
const file = 'src/incompatible-type-binding.ts';

// Two selected-project inputs plus the same number of unrelated roots as
// the historical helper tree. The dashboard loads the real Material graph.
export function prepareMaterialScope(cwd: string) {
  mkdirSync(join(cwd, 'src'), {recursive: true});
  for (const name of [
    'package.json',
    'tsconfig.json',
    file,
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
  const files = [file, 'src/counter-element.ts'].map((name) => join(cwd, name));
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

function cliTrial(
  scope: Scope,
  mode: 'latency',
  options?: {extraImport?: string; cwd?: string}
): number;
function cliTrial(
  scope: Scope,
  mode: 'counters',
  options?: {extraImport?: string; cwd?: string}
): ReturnType<typeof timing>;
function cliTrial(
  scope: Scope,
  mode: 'memory',
  options?: {extraImport?: string; cwd?: string}
): MemoryReport;
function cliTrial(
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
    const args = [bin, '--format', 'list', '--no-color', file];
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
      `${file}:6:4–6:9  error  Type '"bad"' is not assignable to 'number'.  (no-incompatible-type-binding)`,
      '',
      'Checked 1 file. 1 error.',
    ]);
    if (mode === 'memory') return resources(dir);
    if (mode === 'counters') return timing(dir, result.pid, 'spawn');
    return elapsed;
  });
}

const analyzerImport =
  "import {LitAnalyzer} from 'lit-analyzer/lib/analyze/lit-analyzer.js'; export {LitAnalyzer};";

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

function legacyTrial(bin: string, cwd: string) {
  const {elapsed, result} = launch(
    [bin, file, '--strict', '--format', 'list', '--noColor'],
    cwd,
    process.env,
    1
  );
  assert.equal(result.stderr, '');
  assert.deepEqual(
    result.stdout.trim().split(/\s+/).join(' '),
    [
      'Analyzing 1 file...',
      './' + file,
      `6:3 error Type '"bad"' is not assignable to 'number'`,
      '✖ 1 problem in 1 file (1 error, 0 warnings)',
    ].join(' ')
  );
  return elapsed;
}

export function compareCli(runs: number) {
  const bin = resolve(
    process.env.LIT_LEGACY_CLI ??
      join(legacyFixture, 'node_modules/lit-analyzer/cli.js')
  );
  const requireLegacy = createRequire(bin);
  const pkg = requireLegacy('./package.json');
  assert.equal(pkg.name, 'lit-analyzer');
  return isolated((dir) => {
    const helpers = readdirSync(join(legacyFixture, 'src/test'), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((name) => name.endsWith('.ts'))
      .sort();
    assert.equal(helpers.length, 27, 'Expected the original helper graph');
    // Keep the config and source paths identical. Vary only helper contents
    // between the two controls and the full project.
    function project(name: string, bodies?: (index: number) => string) {
      const cwd = join(dir, name);
      mkdirSync(join(cwd, 'src'), {recursive: true});
      for (const path of [
        'tsconfig.json',
        'package.json',
        file,
        'src/counter-element.ts',
      ])
        copyFileSync(join(legacyFixture, path), join(cwd, path));
      symlinkSync(
        join(legacyFixture, 'node_modules'),
        join(cwd, 'node_modules'),
        'dir'
      );
      if (bodies) {
        for (const [index, path] of helpers.entries()) {
          const target = join(cwd, 'src/test', path);
          mkdirSync(dirname(target), {recursive: true});
          writeFileSync(target, bodies(index));
        }
      }
      return cwd;
    }
    const projects = {
      Minimal: project('minimal'),
      Empty: project('empty', () => 'export {};'),
      OneImport: project('one-import', (i) =>
        i === 0 ? analyzerImport : 'export {};'
      ),
      Full: legacyFixture,
    };
    const order: [string, () => number][] = Object.entries(projects).flatMap(
      ([name, cwd]) => [
        ['legacy' + name, () => legacyTrial(bin, cwd)] as [
          string,
          () => number,
        ],
        ['ts7' + name, () => cliTrial('configured', 'latency', {cwd})] as [
          string,
          () => number,
        ],
      ]
    );
    // The original CLI trial selected two explicit files in the full workspace.
    // The separate Minimal copy uses a glob over a smaller source tree.
    const original = {cwd: legacyFixture};
    order.push(['ts7Explicit', () => cliTrial('minimal', 'latency', original)]);
    const samples = Array.from({length: runs}, (_, i) => {
      const sample: Sample = Object.fromEntries(
        order.map(([name]) => [name, []])
      );
      for (const [name, run] of i % 2 ? order.toReversed() : order)
        sample[name].push(run());
      return sample;
    });
    return {
      selectedFiles: 1,
      fixture: 'legacy',
      observations: {
        legacy: {
          bin,
          version: pkg.version,
          typescript: requireLegacy('typescript').version,
        },
        helperCount: helpers.length,
        unselected: Object.fromEntries(
          Object.entries({
            empty: scopeSources.empty,
            typescript:
              "import type {Program} from 'typescript'; export type T = Program;",
            analyzerCore: scopeSources.analyzerCore,
            legacyAnalyzer: analyzerImport,
          }).map(([name, extraImport]) => [
            name,
            cliTrial('minimal', 'counters', {...original, extraImport}),
          ])
        ),
        ts7Memory: {
          Explicit: cliTrial('minimal', 'memory', original),
          Full: cliTrial('configured', 'memory', original),
        },
        oneImportMemory: cliTrial('configured', 'memory', {
          cwd: projects.OneImport,
        }),
        ts7: {
          Explicit: cliTrial('minimal', 'counters', original),
          ...Object.fromEntries(
            Object.entries(projects).map(([name, cwd]) => [
              name,
              cliTrial('configured', 'counters', {cwd}),
            ])
          ),
        },
      },
      summary: summarize(samples),
      samples,
    };
  });
}
