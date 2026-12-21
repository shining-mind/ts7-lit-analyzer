import assert from 'node:assert/strict';
import {resolve, relative} from 'node:path';
import {test} from 'node:test';
import {API, ModuleKind} from 'typescript/async';

import {createSnapshotServices} from '../dist/semantics/index.js';
import {SnapshotSemantics} from '../dist/semantics/snapshot-semantics.js';
import {withSemanticTestProgram} from './semantic-test-program.js';

const project = {id: 'snapshot-test', currentDirectory: '/virtual'};
const fileName = '/virtual/index.ts';

test('snapshot semantics has no transitive discovery or framework imports, including types', async () => {
  const cwd = resolve(import.meta.dirname, '..');
  const api = new API({cwd, runExternalCode: false});
  try {
    const snapshot = await api.createSnapshot({
      createPrograms: [
        {
          rootFiles: [resolve(cwd, 'src/semantics/snapshot-semantics.ts')],
          compilerOptions: {
            module: ModuleKind.NodeNext,
            types: [],
            noLib: true,
          },
        },
      ],
    });
    const program = snapshot.operation.createdPrograms![0];
    const files = (await program.getSourceFileNames()).map((path) =>
      relative(cwd, path).replaceAll('\\', '/')
    );
    const dependencies = files.filter(
      (path) => !path.includes('node_modules/typescript/')
    );
    assert.deepEqual(dependencies.sort(), [
      'src/semantics/contracts.ts',
      'src/semantics/handles.ts',
      'src/semantics/snapshot-semantics.ts',
    ]);
    await snapshot.dispose();
  } finally {
    await api.close();
  }
});

test('range and position queries reuse references within one snapshot without a collector', async () => {
  const text = 'const value: number = 1;';
  await withSemanticTestProgram(
    {[fileName]: text},
    async ({program, snapshotId}) => {
      const semantics = new SnapshotSemantics({program, project, snapshotId});
      const start = text.indexOf('value');
      const range = {start, end: start + 5};
      const ref = await semantics.getTypeAtRange(fileName, range);
      assert.ok(ref);
      assert.equal(await semantics.getTypeAtPosition(fileName, start + 1), ref);
      assert.equal(await semantics.getTypeAtRange(fileName, range), ref);
      assert.equal(await semantics.getTypeText(ref), 'number');
      await assert.rejects(
        semantics.getTypeText({...ref, snapshotId: 'expired'}),
        /different project or snapshot/
      );
      await assert.rejects(
        semantics.getTypeText({...ref, projectId: 'foreign'}),
        /different project or snapshot/
      );
    }
  );
});

test('registered expression nodes need no repeat source lookup in the same snapshot', async (t) => {
  const text = 'const value = 1;';
  await withSemanticTestProgram(
    {[fileName]: text},
    async ({program, snapshotId}) => {
      const semantics = new SnapshotSemantics({program, project, snapshotId});
      const start = text.indexOf('value');
      const range = {start, end: start + 5};
      const node = await semantics.expressionNode(fileName, range);
      assert.ok(node);
      const fresh = new SnapshotSemantics({program, project, snapshotId});
      fresh.registerNodeAtRange(fileName, range, node);
      const source = t.mock.method(program, 'getSourceFile');
      assert.equal(await fresh.expressionNode(fileName, range), node);
      assert.equal(await semantics.expressionNode(fileName, range), node);
      assert.equal(
        await semantics.expressionNode(fileName, {start: 1, end: 3}),
        undefined
      );
      assert.equal(source.mock.callCount(), 0);
      assert.equal(await fresh.expressionNode('/missing.ts', range), undefined);
      assert.equal(source.mock.callCount(), 1);
    }
  );
});

test('eager inherited member origins are stable and reject conflicting registrations', async () => {
  const source = `class Base extends HTMLElement { count = 1; }
    export class A extends Base { run() {} }
    export class B extends Base {}`;
  await withSemanticTestProgram(
    {[fileName]: source},
    async ({program, snapshotId}) => {
      const {semantics, collector} = createSnapshotServices({
        program,
        project,
        snapshotId,
      });
      assert.equal(semantics.program, program);
      assert.equal(semantics.checker, program.getProject().checker);
      const [a, b] = await collector.collectSourceFile(fileName);
      const count = a.members.find((member) => member.memberName === 'count')!;
      const sibling = b.members.find(
        (member) => member.memberName === 'count'
      )!;
      const method = a.members.find((member) => member.memberName === 'run')!;
      assert.ok(
        count.type &&
          count.writeType &&
          sibling.type &&
          method.type &&
          method.signature
      );
      assert.equal(count.declaration.id, sibling.declaration.id);
      assert.notEqual(count.type.id, sibling.type.id);
      assert.notEqual(count.type.id, count.writeType.id);
      const repeated = await collector.collectClassSemantics(
        a.declarationEvidence,
        true
      );
      assert.equal(
        repeated?.members.find((m) => m.memberName === 'count')?.type,
        count.type
      );

      const {handles} = semantics;
      await assert.rejects(
        handles.resolveOperationHandle(method.signature, 'type'),
        /identify a type/
      );
      await assert.rejects(
        handles.resolveOperationHandle(count.type, 'signature'),
        /identify a signature/
      );

      const numberType = await semantics.resolveType(count.type);
      const methodType = await semantics.resolveType(method.type);
      const signature = await handles.resolveOperationHandle(
        method.signature,
        'signature'
      );
      const original = handles.storeHandle('test-origin', {
        kind: 'type',
        value: numberType,
      });
      assert.throws(
        () =>
          handles.storeHandle('test-origin', {kind: 'type', value: methodType}),
        /Conflicting/
      );
      assert.throws(
        () =>
          handles.storeHandle('test-origin', {
            kind: 'signature',
            value: signature,
          }),
        /Conflicting/
      );
      assert.equal(
        handles.storeHandle('test-origin', {kind: 'type', value: numberType}),
        original
      );
      assert.equal(await semantics.resolveType(original), numberType);
    }
  );
});
