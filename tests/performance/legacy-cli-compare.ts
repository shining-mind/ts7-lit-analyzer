import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {isolated, launch} from './hosts.js';
import {cliInput, cliTrial, scopeSources} from './scenarios/cli.js';
import {summarize, type Sample} from './statistics.js';

const legacyFixture = resolve(import.meta.dirname, '../fixtures/legacy');
const analyzerImport =
  "import {LitAnalyzer} from 'lit-analyzer/lib/analyze/lit-analyzer.js'; export {LitAnalyzer};";

function legacyTrial(bin: string, cwd: string) {
  const {elapsed, result} = launch(
    [bin, cliInput, '--strict', '--format', 'list', '--noColor'],
    cwd,
    process.env,
    1
  );
  assert.equal(result.stderr, '');
  assert.deepEqual(
    result.stdout.trim().split(/\s+/).join(' '),
    [
      'Analyzing 1 file...',
      './' + cliInput,
      `6:3 error Type '"bad"' is not assignable to 'number'`,
      '✖ 1 problem in 1 file (1 error, 0 warnings)',
    ].join(' ')
  );
  return elapsed;
}

export function compareLegacyCli(runs: number) {
  const bin = resolve(
    process.env.LIT_LEGACY_CLI ??
      join(legacyFixture, 'node_modules/lit-analyzer/cli.js')
  );
  assert.ok(
    existsSync(bin) && existsSync(join(legacyFixture, 'node_modules')),
    'The optional legacy fixture is required. Run pnpm fixtures:legacy first.'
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
        cliInput,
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
