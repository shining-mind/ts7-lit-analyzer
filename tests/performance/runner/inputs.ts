import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {dirname, isAbsolute, join, resolve, sep} from 'node:path';
import {packages} from './dependencies.js';

const products = [
  'tsconfig.base.json',
  'package.json',
  'pnpm-lock.yaml',
  ...packages.flatMap((name) =>
    ['package.json', 'tsconfig.json', 'tsconfig.build.json', 'src'].map(
      (file) => 'packages/' + name + '/' + file
    )
  ),
  'packages/vscode-extension/rolldown.config.mjs',
  'packages/vscode-extension/licenses',
  'packages/vscode-extension/syntaxes',
];
const harness = [
  'tests/performance',
  'tests/helpers',
  'tests/scenarios',
  'tests/editor',
  'tests/project-builder.ts',
  'packages/vscode-extension/test/helpers',
  'packages/vscode-extension/e2e',
  'packages/vscode-extension/src/test/provider-races.ts',
  'tests/fixtures/reference',
];
const defaultStore = '.test-dist/perf-snapshots';
type Edits = Record<string, string>;
export type Endpoint = {
  revision: string;
  edits: Edits;
  kind: 'commit' | 'working' | 'snapshot';
  id: string;
};

function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

function digest(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}

function entries(root: string, paths: string[], copyTo?: string) {
  const hash = createHash('sha256');
  function visit(file: string) {
    const source = join(root, file);
    const stat = lstatSync(source);
    if (stat.isDirectory()) {
      for (const name of readdirSync(source).sort()) {
        if (['.vite', '.cache', '.git', '.DS_Store'].includes(name)) continue;
        visit(join(file, name));
      }
      return;
    }

    const dest = copyTo && join(copyTo, file);
    if (dest) mkdirSync(dirname(dest), {recursive: true});
    const link = stat.isSymbolicLink();
    if (link) {
      const target = readlinkSync(source);
      const reference = resolve(root, 'tests/fixtures/reference') + sep;
      assert.ok(
        resolve(source).startsWith(reference) &&
          !isAbsolute(target) &&
          resolve(dirname(source), target).startsWith(reference),
        'Unexpected link in measurement input ' + file
      );
    } else {
      assert.ok(stat.isFile(), 'Unsupported measurement input ' + file);
    }
    if (dest) cpSync(source, dest, {recursive: true, verbatimSymlinks: true});

    // Generated install paths vary by machine. The reference lockfile and
    // authored packages define those inputs, including workspace links.
    if (
      file.includes('node_modules' + sep + '.') ||
      file.endsWith('.tsbuildinfo')
    )
      return;
    const origin = dest || source;
    const value = link ? readlinkSync(origin) : readFileSync(origin);
    hash.update(JSON.stringify([file, link, digest(value)]));
  }

  for (const path of paths) visit(path);
  return hash.digest('hex');
}

export function workload(destination?: string, root = '.') {
  const sources = entries(root, harness, destination);
  const lock = digest(readFileSync(join(root, 'pnpm-lock.yaml')));
  return {id: digest(sources + lock), sources, lock};
}

export function restoreWorkload(frozen: string, root: string) {
  for (const file of harness) {
    const destination = join(root, file);
    mkdirSync(dirname(destination), {recursive: true});
    cpSync(join(frozen, file), destination, {
      recursive: true,
      verbatimSymlinks: true,
    });
  }
}

function edits() {
  const files = [
    ...git('diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split(
      '\0'
    ),
    ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
  ].filter(Boolean);
  return Object.fromEntries(
    files.sort().map((file) => {
      const stat = lstatSync(file, {throwIfNoEntry: false});
      if (!stat) return [file, 'deleted'];
      if (stat.isSymbolicLink()) return [file, 'link:' + readlinkSync(file)];
      return [file, stat.isFile() ? digest(readFileSync(file)) : 'directory'];
    })
  );
}

export function changedFiles(base: Endpoint, head: Endpoint) {
  const changed = new Set(
    git(
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      base.revision,
      head.revision,
      '--'
    )
      .split('\0')
      .filter(Boolean)
  );
  for (const file of [...Object.keys(base.edits), ...Object.keys(head.edits)]) {
    if (base.edits[file] !== head.edits[file]) changed.add(file);
  }
  return [...changed].sort();
}

function revision(ref: string) {
  return git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    ref + '^{commit}'
  ).trim();
}

function identity(rev: string, changes: Edits, source: string) {
  return digest(JSON.stringify([rev, changes, source]));
}

export function endpoint(ref?: string, store = defaultStore): Endpoint {
  if (ref === undefined) {
    const revisionId = revision('HEAD');
    const changes = edits();
    const id = identity(revisionId, changes, entries('.', products));
    return {revision: revisionId, edits: changes, id, kind: 'working'};
  }

  if (ref.startsWith('snapshot:')) {
    const id = ref.slice('snapshot:'.length);
    assert.match(id, /^[a-f0-9]{64}$/, 'Invalid snapshot identifier');
    const root = join(store, id);
    const snapshot: Endpoint = JSON.parse(
      readFileSync(join(root, 'capture.json'), 'utf8')
    );
    assert.equal(snapshot.kind, 'snapshot');
    assert.match(snapshot.revision, /^[0-9a-f]{40,64}$/);
    assert.equal(
      identity(snapshot.revision, snapshot.edits, entries(root, products)),
      id,
      'Snapshot was modified'
    );
    return {...snapshot, id};
  }

  const id = revision(ref);
  return {id, revision: id, kind: 'commit', edits: {}};
}

export function materialize(
  source: Endpoint,
  root: string,
  store = defaultStore
) {
  mkdirSync(root, {recursive: true});
  if (source.kind === 'commit') {
    const archive = execFileSync(
      'git',
      ['archive', source.revision, '--', ...products],
      {maxBuffer: 64 * 1024 * 1024}
    );
    execFileSync('tar', ['-xf', '-', '-C', root], {input: archive});
    entries(root, products);
  } else {
    const path = source.kind === 'snapshot' ? join(store, source.id) : '.';
    const files = entries(path, products, root);
    assert.equal(
      identity(source.revision, source.edits, files),
      source.id,
      'Product inputs changed while preparing comparison'
    );
  }
}

export function capture(store = defaultStore) {
  mkdirSync(store, {recursive: true});
  const temp = mkdtempSync(join(store, 'capture-'));
  try {
    const working = endpoint();
    materialize(working, temp);
    const snapshot: Endpoint = {...working, kind: 'snapshot'};
    writeFileSync(join(temp, 'capture.json'), JSON.stringify(snapshot));
    const path = join(store, snapshot.id);
    if (!existsSync(path)) renameSync(temp, path);
    const ref = 'snapshot:' + snapshot.id;
    endpoint(ref, store);
    return ref;
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
}
