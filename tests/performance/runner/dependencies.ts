import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {parseAllDocuments} from 'yaml';

export const packages = [
  'cem-analyzer-ts7',
  'analyzer-core',
  'analyzer-cli',
  'vscode-extension',
];
type Entry = {specifier: string; version: string};
type Importer = {
  dependencies?: Record<string, Entry>;
  devDependencies?: Record<string, Entry>;
  optionalDependencies?: Record<string, Entry>;
};
type Snapshot = {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};
type Lock = {
  lockfileVersion: string;
  importers: Record<string, Importer>;
  packages: Record<string, unknown>;
  snapshots: Record<string, Snapshot>;
};

export type Manifest = {
  name: string;
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

export function manifest(root: string, folder: string): Manifest {
  return JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'));
}

export function readLock(file: string): Lock {
  // pnpm 12 puts its own executable in a separate YAML document.
  const documents = parseAllDocuments(readFileSync(file, 'utf8'));
  const document = documents.at(-1);
  assert.ok(
    document && documents.every((item) => !item.errors.length),
    'Invalid pnpm lockfile'
  );
  const lock: Lock = document.toJS();
  assert.ok(
    lock?.lockfileVersion === '9.0' &&
      lock.snapshots &&
      lock.packages &&
      lock.importers?.['.'],
    'Unsupported pnpm lockfile'
  );
  return lock;
}

const buildTools = new Set([
  'typescript',
  'rolldown',
  '@types/node',
  '@types/vscode',
  '@types/semver',
  '@commander-js/extra-typings',
]);

/** Compare the resolved product and compiler graph, including peer contexts and integrity. */
export function graph(lock: Lock, read: (folder: string) => Manifest) {
  const {importers, packages: entries, snapshots, ...settings} = lock;
  const graph: Record<string, unknown> = {settings};
  const visited = new Set<string>();
  function visit(key: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const snapshot = snapshots[key];
    const entry = entries[key.split('(')[0]];
    assert.ok(snapshot && entry, 'Missing locked dependency ' + key);
    graph[key] = {entry, snapshot};
    for (const [name, version] of Object.entries({
      ...snapshot.dependencies,
      ...snapshot.optionalDependencies,
    })) {
      visit(name + '@' + version);
    }
  }

  for (const path of ['.', ...packages.map((name) => 'packages/' + name)]) {
    const pkg = read(path);
    const importer = importers[path];
    assert.ok(importer, 'Missing workspace importer ' + path);
    for (const section of [
      'dependencies',
      'optionalDependencies',
      'devDependencies',
    ] as const) {
      const current = pkg[section] ?? {};
      const pinned = importer[section] ?? {};
      for (const name of new Set([
        ...Object.keys(current),
        ...Object.keys(pinned),
      ])) {
        if (section === 'devDependencies') {
          // Root VS Code types are for the current editor drivers. The product
          // compiler resolves its own pinned types from the extension importer.
          if (path === '.' && name !== 'typescript' && name !== '@types/node')
            continue;
          if (!buildTools.has(name)) continue;
        }
        const entry = pinned[name];
        assert.ok(
          entry && current[name] === entry.specifier,
          'Outdated lockfile for ' + path + ' ' + name
        );
        graph[[path, section, name].join('/')] = entry;
        if (entry.specifier.startsWith('workspace:')) {
          const target = name.split('/').at(-1)!;
          assert.ok(
            packages.includes(target) &&
              entry.version === 'link:../' + target &&
              read('packages/' + target).name === name,
            'Unexpected workspace resolution for ' + name
          );
        } else {
          visit(name + '@' + entry.version);
        }
      }
    }
  }

  return graph;
}

export function productGraph(
  root: string,
  file = join(root, 'pnpm-lock.yaml')
) {
  return graph(readLock(file), (directory) => manifest(root, directory));
}

export function requireCompatible(
  expected: ReturnType<typeof graph>,
  actual: ReturnType<typeof graph>,
  label: string
) {
  for (const key of new Set([
    ...Object.keys(expected),
    ...Object.keys(actual),
  ])) {
    if (!isDeepStrictEqual(expected[key], actual[key])) {
      throw new Error(
        'Incompatible pnpm lockfile or build inputs in ' + label + ' at ' + key
      );
    }
  }
}
