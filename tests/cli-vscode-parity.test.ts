import assert from 'node:assert/strict';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../packages/analyzer-core/dist/index.js';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFile, realpath} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {test} from 'vitest';
import {fileURLToPath} from 'node:url';
import {createTestProject} from './project-builder.js';

const repository = resolve(import.meta.dirname, '..');

test('CLI and VS Code agree on SVG, registrations and a referenced count binding', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const workspace = join(root, 'project');

  execFileSync(
    process.execPath,
    [
      '--import',
      'tsx/esm',
      'packages/vscode-extension/e2e/run.ts',
      '--providers',
      workspace,
    ],
    {
      cwd: repository,
      // Keep pnpm's Vitest module search paths out of the editor host.
      env: {...process.env, NODE_PATH: undefined, LIT_PARITY_ROOT: root},
      stdio: 'inherit',
    }
  );

  assert.equal(
    await readFile(join(root, 'sibling.ts'), 'utf8'),
    'export const other = 1;'
  );

  const reports = JSON.parse(
    await readFile(join(workspace, 'diagnostics.json'), 'utf8')
  );
  const cli = join(repository, 'packages/analyzer-cli');
  const manifest = JSON.parse(
    await readFile(join(cli, 'package.json'), 'utf8')
  );
  const style = JSON.parse(
    await readFile(join(workspace, 'style-finding.json'), 'utf8')
  );
  const css = spawnSync(
    process.execPath,
    [
      resolve(cli, manifest.bin['ts7-lit-analyzer']),
      '--format',
      'list',
      '--no-color',
      'styles.ts',
    ],
    {cwd: workspace, encoding: 'utf8'}
  );
  assert.equal(css.status, 0, css.stderr);
  const location = (pair: number[]) => pair.map((part) => part + 1).join(':');
  assert.ok(
    css.stdout.includes(
      `styles.ts:${location(style.start)}–${location(style.end)}  warning  ${style.message}  (no-invalid-css)`
    ),
    css.stdout
  );
  const levels = JSON.parse(
    await readFile(join(workspace, 'levels.json'), 'utf8')
  );
  const registry = await createRegistrySession({
    mode: 'consumer',
    configFileName: join(workspace, 'tsconfig.json'),
  });
  try {
    const file = join(workspace, 'levels.ts');
    const text = await readFile(file, 'utf8');
    const result =
      await createTemplateAnalysisSession(registry).analyzeFile(file);
    const position = (offset: number) => {
      const lines = text.slice(0, offset).split(/\r\n|\r|\n/);
      return [lines.length - 1, lines.at(-1)!.length];
    };
    assert.deepEqual(
      result.diagnostics
        .map((item) => {
          assert.equal(item.fileName, file);
          return {
            code: item.source,
            severity: item.severity,
            message: item.message,
            start: position(item.range.start),
            end: position(item.range.end),
          };
        })
        .sort((a, b) => a.start[1] - b.start[1]),
      levels
    );
  } finally {
    await registry.dispose();
  }

  const vector = JSON.parse(
    await readFile(join(workspace, 'vector.json'), 'utf8')
  );
  for (const [folder, file, expected] of [
    [workspace, 'levels.ts', levels],
    [join(workspace, 'alpha'), 'vector.ts', vector],
  ] as const) {
    const output = spawnSync(
      process.execPath,
      [
        resolve(cli, manifest.bin['ts7-lit-analyzer']),
        '--format',
        'list',
        '--no-color',
        file,
      ],
      {cwd: folder, encoding: 'utf8'}
    );
    assert.equal(output.status, 1, output.stderr);
    assert.deepEqual(output.stdout.trimEnd().split(/\r?\n/), [
      ...expected.map(
        (item: {
          start: number[];
          end: number[];
          severity: string;
          message: string;
          code: string;
        }) => {
          const position = (coords: number[]) =>
            coords.map((n) => n + 1).join(':');
          return `${file}:${position(item.start)}–${position(item.end)}  ${item.severity}  ${item.message}  (${item.code})`;
        }
      ),
      '',
      'Checked 1 file. 1 error. 1 warning.',
    ]);
  }
  const files = [
    'src/incompatible-type-binding.ts',
    'src/decorated-counter-consumer.ts',
    'src/mapped-counter-consumer.ts',
    'app.ts',
  ];
  assert.equal(reports.length, files.length);
  for (const [index, file] of files.entries()) {
    const report = reports[index];
    assert.equal(
      await realpath(fileURLToPath(report.uri)),
      await realpath(join(workspace, file))
    );
    const result = spawnSync(
      process.execPath,
      [
        resolve(cli, manifest.bin['ts7-lit-analyzer']),
        '--format',
        'list',
        '--no-color',
        file,
      ],
      {cwd: workspace, encoding: 'utf8', timeout: 30000}
    );
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr, '');

    const position = ([line, character]: [number, number]) =>
      `${line + 1}:${character + 1}`;
    const range = `${position(report.start)}–${position(report.end)}`;
    assert.deepEqual(result.stdout.trimEnd().split(/\r?\n/), [
      `${file}:${range}  ${report.severity}  ${report.message}  (${report.code})`,
      '',
      'Checked 1 file. 1 error.',
    ]);
  }
});

// These editor fixtures also run the built CLI and compare its output with VS Code.
function referenceHost(...args: string[]) {
  execFileSync(
    process.execPath,
    ['--import', 'tsx/esm', 'tests/editor/reference-host.ts', ...args],
    {
      cwd: repository,
      env: {...process.env, NODE_PATH: undefined},
      stdio: 'inherit',
    }
  );
}

test('Reference launch target supports inherited attributes and mapped source navigation', () => {
  referenceHost();
});

test.skip('FIXME #99: VS Code completes the inherited alias from constant decorator options', () => {
  referenceHost('--constant-options');
});

test.each([
  [
    'Playground examples, shared card diagnostics and independent Playground',
    'tests/editor/reference-host.ts',
    ['--shared'],
  ],
  [
    'editor project diagnostics and work counts',
    'tests/editor/editor-project.ts',
    [],
  ],
  [
    'declaration metadata with the separate base first',
    'tests/editor/metadata.ts',
    ['--matrix', '--pair'],
  ],
  [
    'declaration metadata with the documented base first',
    'tests/editor/metadata.ts',
    ['--matrix', '--pair', '--documented'],
  ],
  [
    'declaration metadata with only the separate base',
    'tests/editor/metadata.ts',
    ['--matrix'],
  ],
  [
    'declaration metadata with only the documented base',
    'tests/editor/metadata.ts',
    ['--matrix', '--documented'],
  ],
  [
    'declaration maps and navigation',
    'tests/performance/editor/declaration-maps.ts',
    ['--mapped'],
  ],
] as const)('CLI and VS Code agree on %s', (_name, script, args) => {
  execFileSync(process.execPath, ['--import', 'tsx/esm', script, ...args], {
    cwd: repository,
    env: {...process.env, NODE_PATH: undefined},
    stdio: 'inherit',
  });
});
