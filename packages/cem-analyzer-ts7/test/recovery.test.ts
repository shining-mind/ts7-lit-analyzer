import assert from 'node:assert/strict';
import {resolve, relative} from 'node:path';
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
