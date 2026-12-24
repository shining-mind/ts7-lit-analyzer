import {withTemporaryProject} from '../project-builder.js';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {summarize, type Sample} from './statistics.js';
import {
  checkCatalog,
  prepareCatalog,
  replaceCounter,
} from './scenarios/catalog.js';
import {checkTyping} from './editor-typing.js';

const root = resolve(import.meta.dirname, '../..');
const preload = new URL('./resources.ts', import.meta.url);
type TimingTotals = {
  requestCount: number;
  bytesSent: number;
  bytesReceived: number;
  sourceFilesFetched: number;
  nodesMaterialized: number;
  roundTripMs: number;
  serverTimeMs: number;
  transportOverheadMs: number;
};
type TimingDump = {
  pid: number;
  transport: string;
  timing: {enabled: boolean; totals?: TimingTotals};
  serverTiming?: {enabled: boolean};
  serverTimingError?: string;
};
type MemoryReport = {spawned: number; remainingChildren: number};
type EditorReport = {
  pid: number;
  samples: Sample;
  client?: ReturnType<typeof timing>;
  memory: unknown;
  vscode: string;
  nativePreview: string;
  sdk: string;
  work: Parameters<typeof checkTyping>[1];
};
const json = <T>(file: string): T =>
  JSON.parse(readFileSync(file, 'utf8')) as T;

export function summarizeTiming(
  dumps: TimingDump[],
  pid: number,
  transport: string
) {
  const matches = dumps.filter(
    (item) => item.pid === pid && item.transport === transport
  );
  assert.equal(matches.length, 1, 'Expected one TS7 client for this trial');
  const [dump] = matches;
  assert.equal(dump.timing.enabled, true);
  assert.ok(dump.timing.totals);
  const {
    requestCount,
    bytesSent,
    bytesReceived,
    sourceFilesFetched,
    nodesMaterialized,
    roundTripMs,
    serverTimeMs,
    transportOverheadMs,
  } = dump.timing.totals;
  assert.ok(requestCount > 0 && bytesSent > 0 && bytesReceived > 0);
  const hasServer =
    dump.serverTiming?.enabled === true && !dump.serverTimingError;
  return {
    requestCount,
    bytesSent,
    bytesReceived,
    sourceFilesFetched,
    nodesMaterialized,
    roundTripMs,
    serverTimeMs: hasServer ? serverTimeMs : null,
    transportOverheadMs: hasServer ? transportOverheadMs : null,
  };
}

export function timing(dir: string, pid: number, transport: string) {
  return summarizeTiming(
    readdirSync(dir)
      .filter((name) => name.startsWith('timing-') && name.endsWith('.json'))
      .map((name) => json<TimingDump>(join(dir, name))),
    pid,
    transport
  );
}

export function isolated<T>(action: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'lit-perf-'));
  try {
    return action(dir);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

export function launch(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  expected = 0
) {
  const options = {
    cwd,
    env,
    encoding: 'utf8' as const,
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  };
  const start = performance.now();
  const result = spawnSync(process.execPath, args, options);
  const elapsed = performance.now() - start;
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    expected,
    (result.stdout + result.stderr).slice(-3000)
  );
  return {elapsed, result};
}

export function resources(dir: string) {
  const memory = json<MemoryReport>(join(dir, 'memory.json'));
  assert.ok(memory.spawned > 0, 'Missing TS7 child process');
  assert.equal(memory.remainingChildren, 0, 'Native client outlived its owner');
  return memory;
}

export function instrument(dir: string) {
  return {...process.env, LIT_PERF_RESOURCES: join(dir, 'memory.json')};
}

export async function catalogBenchmark(runs: number) {
  const samples: Sample[] = [];
  for (let i = 0; i < runs; i++) {
    await withTemporaryProject(async ({root: workspace}) => {
      await prepareCatalog(workspace);
      const initial = checkCatalog(workspace, 'number');
      replaceCounter(workspace);
      const updated = checkCatalog(workspace, 'string');
      samples.push({initial: [initial.elapsed], updated: [updated.elapsed]});
    });
  }
  return {summary: summarize(samples), samples};
}

export function coreMemory() {
  const measurements: Record<string, MemoryReport> = {};
  for (const scenario of ['template', 'edit', 'large', 'large-member']) {
    measurements[scenario] = isolated((dir) => {
      launch(
        [
          '--import',
          preload.href,
          '--import',
          import.meta.resolve('tsx/esm'),
          join(import.meta.dirname, 'trial.ts'),
          scenario,
          scenario === 'large-member' ? '4' : '20',
          '0',
        ],
        root,
        instrument(dir)
      );
      return resources(dir);
    });
  }
  return measurements;
}

const fixture = join(root, 'tests/fixtures/reference/apps/playground/inputs');
const referenceModules = join(root, 'tests/fixtures/reference/node_modules');
const legacyFixture = join(root, 'tests/fixtures/legacy');
const file = 'src/incompatible-type-binding.ts';

function cliTrial(
  scope: string,
  mode: 'latency',
  options?: {extraImport?: string; cwd?: string}
): number;
function cliTrial(
  scope: string,
  mode: 'counters',
  options?: {extraImport?: string; cwd?: string}
): ReturnType<typeof timing>;
function cliTrial(
  scope: string,
  mode: 'memory',
  options?: {extraImport?: string; cwd?: string}
): MemoryReport;
function cliTrial(
  scope: string,
  mode: 'latency' | 'counters' | 'memory',
  {extraImport, cwd = fixture}: {extraImport?: string; cwd?: string} = {}
) {
  return isolated((dir) => {
    const pkg = join(root, 'packages/analyzer-cli');
    const bin = resolve(
      pkg,
      json<{bin: Record<string, string>}>(join(pkg, 'package.json')).bin[
        'ts7-lit-analyzer'
      ]
    );
    const args = [bin, '--format', 'list', '--no-color', file];
    if (scope === 'minimal') {
      const config = join(dir, 'tsconfig.json');
      const files = [file, 'src/counter-element.ts'].map((name) =>
        join(cwd, name)
      );
      if (extraImport) {
        if (cwd === fixture) {
          const modules = join(dir, 'node_modules');
          mkdirSync(join(modules, '@ts7-lit-analyzer'), {recursive: true});
          symlinkSync(
            join(referenceModules, 'lit'),
            join(modules, 'lit'),
            'dir'
          );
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
          symlinkSync(
            join(cwd, 'node_modules'),
            join(dir, 'node_modules'),
            'dir'
          );
        }
        const extra = join(dir, 'unselected.ts');
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({type: 'module'})
        );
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
      args.push('--project', config);
    }
    const env: NodeJS.ProcessEnv =
      mode === 'memory' ? instrument(dir) : {...process.env};
    if (mode === 'memory') {
      args.unshift('--import', preload.href);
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

// Vary only a third root, never the selected consumer.
export function cliScope() {
  const cases = {
    empty: 'export {};',
    typescript:
      "import type {Program} from 'typescript'; export type T = Program;",
    analyzerCore:
      "import type {AnalyzerConfig} from '@ts7-lit-analyzer/analyzer-core'; export type T = AnalyzerConfig;",
    lit: "import type {LitElement} from 'lit'; export type T = LitElement;",
  };
  return Object.fromEntries(
    Object.entries(cases).map(([name, source]) => [
      name,
      cliTrial('minimal', 'counters', {extraImport: source}),
    ])
  );
}

export function cliBenchmark(runs: number) {
  const scopes = ['minimal', 'configured'] as const;
  const samples = Array.from({length: runs}, (_, index) => {
    const sample: Sample = {minimal: [], configured: []};
    for (const scope of index % 2 ? scopes.toReversed() : scopes)
      sample[scope].push(cliTrial(scope, 'latency'));
    return sample;
  });
  const observations = Object.fromEntries(
    scopes.map((scope) => [
      scope,
      {
        client: cliTrial(scope, 'counters'),
        memory: cliTrial(scope, 'memory'),
      },
    ])
  );
  return {
    selectedFiles: 1,
    fixture: 'reference counter',
    configurations: {minimal: 'two explicit files', configured: 'src/**/*.ts'},
    summary: summarize(samples),
    samples,
    observations,
  };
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
    assert.ok(helpers.length > 0);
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
        oneImportMemory: cliTrial('configured', 'memory', {
          cwd: projects.OneImport,
        }),
        ts7: Object.fromEntries(
          Object.entries(projects).map(([name, cwd]) => [
            name,
            cliTrial('configured', 'counters', {cwd}),
          ])
        ),
      },
      summary: summarize(samples),
      samples,
    };
  });
}

export function editorBenchmark(
  runs: number,
  repeats: number,
  fixture = 'counter'
) {
  assert.ok(
    process.env.NATIVE_PREVIEW_VSIX,
    'Set NATIVE_PREVIEW_VSIX to the pinned Native Preview archive.'
  );
  const launcher = join(root, 'tests/performance/editor/benchmark.ts');
  function trial(collect: boolean) {
    return isolated((dir) => {
      const file = join(dir, 'report.json');
      launch(
        [
          '--import',
          import.meta.resolve('tsx/esm'),
          launcher,
          file,
          String(repeats),
          fixture,
        ],
        root,
        collect ? {...process.env, TS_API_TIMING_DIR: dir} : process.env
      );
      const report = json<EditorReport>(file);
      if (collect) report.client = timing(dir, report.pid, 'socket');
      return report;
    });
  }
  const samples = Array.from({length: runs}, () => trial(false).samples);
  const {client, memory, vscode, nativePreview, sdk, work} = trial(true);
  return {
    fixture,
    openFiles: fixture === 'discovery' ? 2 : 1,
    debounceMs: 100,
    vscode,
    nativePreview,
    sdk,
    summary:
      fixture === 'typing'
        ? checkTyping(samples, work, repeats)
        : summarize(samples),
    samples,
    observations: {
      client,
      sharedExtensionHost: memory,
      nativeRssBytes: null,
      ...(work && {work}),
    },
  };
}
