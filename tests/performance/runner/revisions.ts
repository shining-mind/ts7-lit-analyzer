import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import type {Product, Side} from '../types.js';
import {
  manifest,
  packages,
  productGraph,
  requireCompatible,
} from './dependencies.js';
import {
  materialize,
  restoreWorkload,
  workload,
  type Endpoint,
} from './inputs.js';

function link(source: string, destination: string) {
  mkdirSync(dirname(destination), {recursive: true});
  symlinkSync(realpathSync(source), destination, 'junction');
}

function linkDependencies(root: string, folder: string) {
  const pkg = manifest('.', folder);
  const external = {
    ...pkg.devDependencies,
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
  };
  for (const [name, version] of Object.entries(external)) {
    const path = join(folder, 'node_modules', name);
    if (version.startsWith('workspace:')) {
      const target = join(root, 'packages', name.split('/').at(-1)!);
      assert.equal(manifest(target, '.').name, name);
      link(target, join(root, path));
    } else {
      const actual = manifest(path, '.');
      assert.equal(actual.name, name);
      assert.equal(
        actual.version,
        version,
        'Installed version mismatch for ' + path
      );
      link(path, join(root, path));
    }
  }
}

function build(root: string, products: Product[]) {
  linkDependencies(root, '.');
  const compiler = join(root, 'node_modules/typescript/bin/tsc');
  for (const name of packages) {
    if (name === 'analyzer-cli' && !products.includes('cli')) continue;
    if (name === 'vscode-extension' && !products.includes('editor')) continue;

    const folder = join('packages', name);
    const cwd = join(root, folder);
    linkDependencies(root, folder);
    const options = {
      cwd,
      stdio: ['ignore', 2, 2] as ['ignore', number, number],
    };

    if (name === 'vscode-extension') {
      const cache = join(folder, '.vscode-test');
      if (existsSync(cache)) link(cache, join(root, cache));
      execFileSync(
        process.execPath,
        [join(cwd, 'node_modules/rolldown/bin/cli.mjs'), '-c'],
        options
      );
    }

    execFileSync(
      process.execPath,
      [compiler, '-p', 'tsconfig.build.json'],
      options
    );
  }
}

type Builds = {
  roots: Record<Side, string>;
  workload: ReturnType<typeof workload>;
};

export async function withBuilds<T>(
  sources: Record<Side, Endpoint>,
  products: Product[],
  measure: (builds: Builds) => Promise<T>
) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lit-compare-')));
  try {
    const frozen = join(dir, 'workload');
    const inputs = workload(frozen);
    const roots = {base: join(dir, 'base'), head: join(dir, 'head')};
    const expected = productGraph('.');
    requireCompatible(
      expected,
      productGraph('.', 'node_modules/.pnpm/lock.yaml'),
      'installed dependencies'
    );

    for (const side of ['base', 'head'] as const) {
      materialize(sources[side], roots[side]);
      requireCompatible(expected, productGraph(roots[side]), side);
      restoreWorkload(frozen, roots[side]);
    }

    for (const root of Object.values(roots)) build(root, products);
    return await measure({roots, workload: inputs});
  } finally {
    rmSync(dir, {recursive: true, force: true, maxRetries: 3});
  }
}
