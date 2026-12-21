import assert from 'node:assert/strict';
import {resolve, relative, join} from 'node:path';
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  realpath,
  rename,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {Artifacts} from '../dist/recovery/artifacts.js';
import {withAnalyzerWork, type AnalyzerWork} from '../dist/embedded.js';
import {test} from 'node:test';
import {API, ModuleKind, Snapshot} from 'typescript/async';
import {collectSupplementary} from '../dist/recovery/program.js';
import {createFragment} from '../dist/strategies/abstract.js';

test('recovery has no transitive imports of framework implementations', async () => {
  const cwd = resolve(import.meta.dirname, '..');
  const api = new API({cwd, runExternalCode: false});
  try {
    const snapshot = await api.createSnapshot({
      createPrograms: [
        {
          rootFiles: ['recovery', 'bindings'].map((n) =>
            resolve(cwd, 'src/recovery/' + n + '.ts')
          ),
          compilerOptions: {
            module: ModuleKind.NodeNext,
            types: [],
            noLib: true,
          },
        },
      ],
    });
    try {
      const paths = (
        await snapshot.operation.createdPrograms![0].getSourceFileNames()
      ).map((path) => relative(cwd, path).replaceAll('\\', '/'));
      assert.ok(paths.includes('src/recovery/program.ts'));
      assert.deepEqual(
        paths.filter((path) => path.startsWith('src/strategies/')),
        ['src/strategies/abstract.ts']
      );
    } finally {
      await snapshot.dispose();
    }
  } finally {
    await api.close();
  }
});

test('isolated recovery uses only supplied strategies and releases both successful and failed snapshots', async (t) => {
  const api = new API({cwd: '/virtual', runExternalCode: false});
  try {
    const path = '/virtual/element.js';
    const files = new Map([[path, 'export class Element {}']]);
    const release = t.mock.method(Snapshot.prototype, 'dispose');
    const facts = await collectSupplementary(api, files, [
      {
        collect: async ({program, sourceFiles}) => {
          assert.deepEqual(
            sourceFiles.map((f) => f.fileName),
            [path]
          );
          assert.deepEqual(await program.getSourceFileNames(), [path]);
          assert.equal(
            await program.getSourceFile('/virtual/consumer.ts'),
            undefined
          );
          return [
            createFragment({
              id: 'custom',
              fileName: path,
              range: {start: 0, end: 1},
            }),
          ];
        },
      },
    ]);
    assert.deepEqual([...facts.keys()], ['custom']);
    await assert.rejects(
      collectSupplementary(api, files, [
        {
          collect: async () => {
            throw new Error('test failure');
          },
        },
      ]),
      /test failure/
    );
    assert.equal(release.mock.callCount(), 2);
    for (const call of release.mock.calls)
      assert.ok(call.this instanceof Snapshot && call.this.isDisposed());
  } finally {
    await api.close();
  }
});

test('installed metadata follows a directory alias without accepting conflicting overlays or a package escape', async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'artifact-overlays-'))
  );
  t.after(() => rm(root, {recursive: true, force: true}));
  const pkg = join(root, 'store');
  const link = join(root, 'linked');
  const file = join(pkg, 'component.js');
  const alias = join(link, 'component.js');
  await mkdir(pkg);
  await writeFile(file, 'disk');
  await symlink(pkg, link, 'junction');
  const overlay = new Map([[alias, 'current']]);
  const prior = new Artifacts({}, new Map());
  prior.read(pkg, file);
  assert.equal(prior.matchesOverlays(overlay), false);
  const observed = new Artifacts({}, overlay);
  assert.deepEqual(observed.read(pkg, file), {
    status: 'read',
    file,
    text: 'current',
  });
  assert.deepEqual(new Set(observed.files()), new Set([file, alias]));
  assert.ok(!observed.matchesOverlays(new Map([[file, 'current']])));
  const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
  const untouched = new Map([...overlay, [join(root, 'other.ts'), 'changed']]);
  assert.ok(withAnalyzerWork(work, () => observed.matchesOverlays(untouched)));
  assert.equal(work.counts.physicalChecks ?? 0, 0);
  assert.ok(!observed.matchesOverlays(new Map()));
  assert.ok(!observed.matchesOverlays(new Map([[alias, 'next']])));
  const conflict = new Artifacts(
    {},
    new Map([...overlay, [file, 'different']])
  );
  assert.equal(conflict.read(pkg, file).status, 'blocked');
  const restricted = new Artifacts({allowRead: () => false}, overlay);
  assert.equal(restricted.read(pkg, file).status, 'blocked');
  await rename(link, join(root, 'old'));
  await symlink(root, link, 'junction');
  await writeFile(join(root, 'component.js'), 'outside');
  assert.equal(observed.current(overlay), false);
  const restored = new Artifacts({}, overlay);
  assert.deepEqual(restored.read(pkg, file), {
    status: 'read',
    file,
    text: 'disk',
  });
  const escape = join(pkg, 'escape.js');
  await symlink(join(root, 'component.js'), escape);
  assert.equal(restored.read(pkg, escape).status, 'blocked');
});

test('unrelated script edits do not reverify all installed files', async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'unrelated-script-'))
  );
  t.after(() => rm(root, {recursive: true, force: true}));
  const pkg = join(root, 'pkg');
  await mkdir(pkg);
  const other = join(root, 'other.js');
  await writeFile(other, 'unrelated');
  const previous = new Map([[other, 'first']]);
  const observed = new Artifacts({}, previous);
  for (let i = 0; i < 64; i++) {
    const file = join(pkg, i + '.js');
    await writeFile(file, String(i));
    assert.equal(observed.read(pkg, file).status, 'read');
    if (i !== 0 && i !== 63) continue;
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    withAnalyzerWork(work, () => {
      assert.ok(observed.matchesOverlays(new Map([[other, 'second']])));
      assert.ok(observed.matchesOverlays(new Map([[other, 'third']])));
      assert.ok(observed.matchesOverlays(new Map()));
    });
    assert.equal(work.counts.artifactChecks ?? 0, 0);
    assert.ok((work.counts.physicalChecks ?? 0) <= 2);
  }
  await rename(other, join(root, 'unrelated.js'));
  await symlink(join(pkg, '48.js'), other);
  assert.ok(!observed.matchesOverlays(new Map([[other, 'edited']])));
});

test('retargeting a package directory invalidates identical overlay text at the same logical path', async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'overlay-retarget-'))
  );
  t.after(() => rm(root, {recursive: true, force: true}));
  const pkg = join(root, 'store');
  for (const name of ['v1', 'v2']) {
    await mkdir(join(pkg, name), {recursive: true});
    await writeFile(join(pkg, name, 'part.js'), 'disk');
  }
  const link = join(root, 'linked');
  const dir = join(pkg, 'current');
  await symlink(pkg, link, 'junction');
  await symlink(join(pkg, 'v1'), dir, 'junction');
  const overlay = new Map([[join(link, 'current', 'part.js'), 'same']]);
  const observed = new Artifacts({}, overlay);
  assert.deepEqual(observed.read(pkg, join(dir, 'part.js')), {
    status: 'read',
    text: 'same',
    file: join(pkg, 'v1', 'part.js'),
  });
  assert.ok(observed.current(overlay));
  await rename(dir, join(pkg, 'old'));
  await symlink(join(pkg, 'v2'), dir, 'junction');
  assert.equal(observed.current(overlay), false);
  assert.deepEqual(new Artifacts({}, overlay).read(pkg, join(dir, 'part.js')), {
    status: 'read',
    text: 'same',
    file: join(pkg, 'v2', 'part.js'),
  });
});
