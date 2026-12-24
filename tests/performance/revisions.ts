import {execFileSync} from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';

const packages = ['cem-analyzer-ts7', 'analyzer-core'];
const inputs = [
  'tsconfig.base.json',
  'pnpm-lock.yaml',
  ...packages.flatMap((name) =>
    ['package.json', 'tsconfig.json', 'tsconfig.build.json', 'src'].map(
      (file) => `packages/${name}/${file}`
    )
  ),
];

export function commit(ref: string) {
  return execFileSync(
    'git',
    ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    {encoding: 'utf8'}
  ).trim();
}

function sources(dir: string, revision: string | undefined) {
  if (revision) {
    const archive = execFileSync(
      'git',
      ['archive', revision, '--', ...inputs],
      {
        maxBuffer: 64 * 1024 * 1024,
      }
    );
    execFileSync('tar', ['-xf', '-', '-C', dir], {input: archive});
  } else {
    for (const path of inputs) {
      cpSync(path, join(dir, path), {recursive: true});
    }
  }

  if (
    !readFileSync(join(dir, 'pnpm-lock.yaml')).equals(
      readFileSync('pnpm-lock.yaml')
    )
  ) {
    throw new Error(
      'Comparison requires the same pnpm-lock.yaml as the current checkout.'
    );
  }
}

// Reuse installed third-party dependencies. Workspace imports must resolve
// inside this build, especially core's import of the embedded discovery engine.
function linkDependencies(dir: string, name: string) {
  const relative = join('packages', name);
  const pkg = JSON.parse(
    readFileSync(join(dir, relative, 'package.json'), 'utf8')
  );
  const dependencies: Record<string, string> = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
  };
  for (const [dependency, version] of Object.entries(dependencies)) {
    const path = join(relative, 'node_modules', dependency);
    const target = version.startsWith('workspace:')
      ? join(dir, 'packages', dependency.split('/').at(-1)!)
      : realpathSync(path);
    const destination = join(dir, path);
    mkdirSync(dirname(destination), {recursive: true});
    symlinkSync(target, destination, 'junction');
  }
}

function build(dir: string, revision: string | undefined) {
  mkdirSync(dir);
  sources(dir, revision);
  symlinkSync(
    realpathSync('node_modules'),
    join(dir, 'node_modules'),
    'junction'
  );
  for (const name of packages) {
    linkDependencies(dir, name);
    execFileSync(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '-p',
        join(dir, 'packages', name, 'tsconfig.build.json'),
      ],
      {stdio: ['ignore', 2, 2]}
    );
  }

  // Both versions use today's workload and assertions with the same fixture cwd.
  const harness = join(dir, 'tests/performance');
  mkdirSync(harness, {recursive: true});
  writeFileSync(join(harness, 'package.json'), '{"type":"module"}');
  for (const file of [
    'trial.ts',
    'large.ts',
    '../helpers/discovery-project.ts',
    '../project-builder.ts',
  ]) {
    mkdirSync(dirname(join(harness, file)), {recursive: true});
    copyFileSync(join(import.meta.dirname, file), join(harness, file));
  }

  return join(harness, 'trial.ts');
}

export function withBuilds<T>(
  base: string | undefined,
  head: string | undefined,
  measure: (paths: {base: string; head: string}) => T
) {
  const dir = mkdtempSync(join(tmpdir(), 'lit-compare-'));
  try {
    const paths = {
      base: build(join(dir, 'base'), base),
      head: build(join(dir, 'head'), head),
    };
    return measure(paths);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
