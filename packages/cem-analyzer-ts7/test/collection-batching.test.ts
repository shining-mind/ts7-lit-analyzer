import assert from 'node:assert/strict';
import {vi, test} from 'vitest';

import type {PathKey, RootedFilePath} from 'typescript/ast';
import type {ProjectSnapshot} from '../dist/graph/module-graph.js';
import type {SnapshotFactory} from '../dist/session/snapshot-factory.js';
import {createDiscoverySession} from '../dist/session/index.js';
import {RegistrationIndex} from '../dist/registry/registration-index.js';
import {ComponentCollector} from '../dist/semantics/collector.js';
import {collectFrameworkMetadata} from '../dist/strategies/index.js';
import {mapInBatches} from '../dist/batches.js';
import {createSnapshotServices} from '../dist/semantics/index.js';
import {
  spyOnSymbolLookup,
  withSemanticTestProgram,
} from './semantic-test-program.js';

test('queries overlap within a group and preserve input order across groups', async () => {
  const started: number[] = [];
  const first = Promise.withResolvers<void>();
  const result = mapInBatches(['a', 'b', 'c'], 2, async (value, index) => {
    started.push(index);
    if (index === 0) await first.promise;
    return value + index;
  });

  assert.deepEqual(started, [0, 1]);
  first.resolve();
  assert.deepEqual(await result, ['a0', 'b1', 'c2']);
  assert.deepEqual(started, [0, 1, 2]);
});

test('a failed group drains and reports the first input failure without advancing', async () => {
  const finished: number[] = [];
  const result = mapInBatches([0, 1, 2, 3], 3, async (index) => {
    if (index === 0) await Promise.resolve();
    if (index === 2) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    finished.push(index);
    if (index < 2) throw new Error('failure ' + index);
    return index;
  });

  await assert.rejects(result, /failure 0/);
  assert.deepEqual(finished, [1, 0, 2]);
});

test('batched members preserve parameter flags, issues and shared checker types', async () => {
  const fileName = '/virtual/index.ts';
  const fields = Array.from({length: 70}, (_, index) => 'field' + index);
  const parameters = Array.from({length: 9}, (_, index) => 'p' + index);
  const source = `
    class Base extends HTMLElement { inherited = 1; }
    export class Example extends Base {
      run(${parameters.join(', ')}, label = '', ...extra: number[]) {}
      private hidden = false;
      broken: MissingType;
      ${fields.map((name) => name + ' = 0;').join('\n')}
      finish(last) {}
    }
  `;

  await withSemanticTestProgram(
    {[fileName]: source},
    async ({program, snapshotId}) => {
      const {collector, semantics} = createSnapshotServices({
        program,
        project: {id: 'batch-test', currentDirectory: '/virtual'},
        snapshotId,
      });

      for (const materializeTypes of [false, true]) {
        const [component] = await collector.collectSourceFile(fileName, {
          materializeTypes,
        });

        const names = ['run', 'broken', ...fields, 'finish', 'inherited'];
        const members = component.declaration.members;
        assert.deepEqual(
          members?.map(({name}) => name),
          names
        );

        assert.deepEqual(
          component.members.map(({memberName}) => memberName),
          names
        );

        assert.deepEqual(
          component.analysis.issues.map(({message}) => message),
          [
            ...parameters.map(
              (name) => `The type of ${name} is implicitly any.`
            ),
            'The checker could not resolve the type of broken.',
            'The type of last is implicitly any.',
          ]
        );

        const method = members?.[0];
        assert.ok(method?.kind === 'method');
        assert.deepEqual(
          method.parameters?.map(({name, optional, rest}) => [
            name,
            optional,
            rest,
          ]),
          [
            ...parameters.map((name) => [name, false, false]),
            ['label', true, false],
            ['extra', false, true],
          ]
        );

        assert.equal(
          method.parameters?.at(-1)?.type?.text,
          materializeTypes ? 'number[]' : undefined
        );

        if (materializeTypes) {
          const [run, , field] = component.members;
          const inherited = component.members.at(-1);
          assert.ok(run.type && run.signature && field.type && inherited?.type);
          assert.equal(field.type.snapshotId, snapshotId);
          assert.notEqual(field.type, inherited.type);
          assert.equal(
            await semantics.isAssignable(field.type, inherited.type),
            true
          );

          assert.equal(
            await semantics.isAssignable(field.type, run.type),
            false
          );
        } else {
          assert.ok(
            component.members.every(({type, signature}) => !type && !signature)
          );
        }
      }
    }
  );
});

test('registration lookups can finish out of order and retry a failed lookup', async () => {
  const name = '/virtual/index.ts';
  const text = `export class First extends HTMLElement {}
    export class Second extends HTMLElement {}
    customElements.define('x-first', First);
    customElements.define('x-second', Second);
    customElements.define('x-other', First);`;
  await withSemanticTestProgram({[name]: text}, async ({program}) => {
    const checker = program.getProject().checker;
    const sourceFile = await program.getSourceFile(name);
    assert.ok(sourceFile);
    const getSymbol = checker.getSymbolAtLocation.bind(checker);
    const finished: string[] = [];
    let fail = true;
    spyOnSymbolLookup(checker).mockImplementation(async (node) => {
      const identifier = node.getText();
      if (identifier === 'First')
        await new Promise<void>((resolve) => setImmediate(resolve));
      finished.push(identifier);
      if (identifier === 'Second' && fail)
        throw new Error('registration failure');
      return getSymbol(node);
    });
    const collect = () =>
      collectFrameworkMetadata(
        {checker, program, sourceFiles: [sourceFile]},
        undefined,
        'index'
      );
    await assert.rejects(collect(), /registration failure/);
    assert.deepEqual(finished, ['Second', 'First', 'First']);
    fail = false;
    const results = await collect();
    assert.deepEqual(
      results.map((fragment) =>
        fragment.registrations.map((item) => item.tagName)
      ),
      [['x-first', 'x-other'], ['x-second']]
    );
    assert.deepEqual(finished, ['Second', 'First', 'First', 'Second']);
  });
});

test('one class collection per declaration retains ordered aliases in both modes', async (t) => {
  const fileName = '/virtual/index.ts';
  const options = {
    mode: 'standalone' as const,
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [
      {
        fileName,
        text: "export {First as Alias, Second as Other} from './elements.js';",
      },
      {
        fileName: '/virtual/elements.ts',
        text: `
        export class Base extends HTMLElement { idText = ''; }
        export class First extends Base {}
        export class Second extends Base {}
        customElements.define('x-first',First);
        customElements.define('x-second',Second);`,
      },
    ],
  };
  const collect = vi.spyOn(ComponentCollector.prototype, 'collectClass');
  const eager = await createDiscoverySession(options);
  t.onTestFinished(() => eager.dispose());
  const lazy = await createDiscoverySession({...options, eagerness: 'lazy'});
  t.onTestFinished(() => lazy.dispose());
  const result = await eager.collect();
  assert.equal(collect.mock.calls.length, 2);
  const scope = await lazy.collectScope([fileName]);
  const ids = scope.components.map((c) => c.declarationEvidence.id);
  const enriched = await lazy.enrich([...ids, ...ids]);
  assert.equal(collect.mock.calls.length, 4);
  for (const {components} of [result, enriched]) {
    assert.deepEqual(
      components.map((c) =>
        c.consumerProvenance?.map((item) => item.exportName)
      ),
      [
        ['Alias', 'First'],
        ['Other', 'Second'],
      ]
    );
    assert.deepEqual(
      components.map((c) => c.members.map((m) => m.memberName)),
      [['idText'], ['idText']]
    );
  }
});

test('registration-only refresh matches a fresh index, including shifted ranges and documented names', async (t) => {
  const fileName = '/virtual/register.ts';
  const declarations = `/** @tagName documented-one */
    export class First extends HTMLElement { count = 0; }
    export class Second extends HTMLElement {}`;
  const calls = `import {First,Second} from './elements.js';
    customElements.define('x-a', First);
    customElements.define('x-b', Second);`;
  const open = async (text: string) => {
    const session = await createDiscoverySession({
      mode: 'standalone',
      eagerness: 'lazy',
      currentDirectory: '/virtual',
      rootFiles: [fileName],
      files: [
        {fileName, text},
        {fileName: '/virtual/elements.ts', text: declarations},
      ],
    });
    t.onTestFinished(() => session.dispose());
    return session;
  };
  const session = await open(calls);
  const initial = await session.collectScope([fileName]);
  const original = structuredClone(initial.components);
  const refresh = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  const renamed = calls.replace('x-a', 'x-longer-name').replace('x-b', 'x-new');
  const updated = await session.update([{fileName, text: renamed}]);
  assert.equal(refresh.mock.calls.length, 0);
  assert.deepEqual(initial.components, original);
  assert.deepEqual(
    updated.components.map((c) => c.declaration.tagName),
    ['documented-one', 'x-new']
  );
  const fresh = await (await open(renamed)).collectScope([fileName]);
  const comparable = (result: typeof fresh) =>
    result.components.map((c) => ({...c, project: c.project.currentDirectory}));
  assert.deepEqual(comparable(updated), comparable(fresh));
  const changed = renamed.replace("'x-new', Second", "'x-new', First");
  const fallback = await session.update([{fileName, text: changed}]);
  assert.equal(refresh.mock.calls.length, 2);
  assert.deepEqual(
    comparable(fallback),
    comparable(await (await open(changed)).collectScope([fileName]))
  );
});

test('lazy queries cache successful origins separately and retry after failure', async (t) => {
  const name = '/virtual/index.ts';
  const text = `export class Example extends HTMLElement {
    get value(): number { return 1; }
    set value(next: string | number) {}
  }
  customElements.define('x-example', Example);`;
  const session = await createDiscoverySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/virtual',
    rootFiles: [name],
    files: [{fileName: name, text}],
    collectTiming: true,
  });
  t.onTestFinished(() => session.dispose());
  const scope = await session.collectScope([name]);
  const id = scope.components[0].declarationEvidence.id;
  await session.enrich([id]);
  const state = (
    session as unknown as {state: ReturnType<typeof createSnapshotServices>}
  ).state;
  const lookup = vi.spyOn(state.semantics.checker, 'getTypeOfSymbolAtLocation');
  lookup.mockImplementationOnce(async () => {
    throw new Error('injected lookup failure');
  });
  await assert.rejects(
    session.getMemberType(id, 'value'),
    /injected lookup failure/
  );
  const [read, second, write] = await Promise.all([
    session.getMemberType(id, 'value'),
    session.getMemberType(id, 'value'),
    session.getMemberWriteType(id, 'value'),
  ]);
  assert.equal(lookup.mock.calls.length, 3);
  assert.ok(read && second && write);
  assert.equal(read.reference, second.reference);
  assert.notEqual(read.reference, write.reference);
  assert.equal(read.text, 'number');
  assert.equal(write.text, 'string | number');
  read.text = 'mutated';
  await session.resetTimingInfo();
  assert.equal((await session.getMemberType(id, 'value'))?.text, 'number');
  assert.equal(
    (await session.getMemberWriteType(id, 'value'))?.reference,
    write.reference
  );
  assert.equal((await session.getTimingInfo()).totals.requestCount, 0);
});

test('source membership drains a bounded group and reports its first input failure', async (t) => {
  const fileName = '/virtual/index.ts';
  const session = await createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: 'export const x = 1;'}],
  });
  t.onTestFinished(() => session.dispose());
  const {snapshots, state} = session as unknown as {
    snapshots: SnapshotFactory;
    state: ProjectSnapshot;
  };
  const {program} = state.project;
  const metadata = await program.getSourceFileMetadata(fileName);
  assert.ok(metadata);
  const inputs = Array.from({length: 600}, (_, i) => `/virtual/file-${i}.ts`);
  const started: string[] = [];
  const finished: string[] = [];
  const first = new Error('first input');
  let failing = true;
  vi.spyOn(program, 'getSourceFileNames').mockImplementation(
    async () =>
      ['/virtual/node_modules/pkg/index.ts', ...inputs] as RootedFilePath[]
  );
  vi.spyOn(program, 'getSourceFileMetadata').mockImplementation(
    async (file) => {
      assert.ok(typeof file === 'string');
      started.push(file);
      try {
        if (file === inputs[1] && failing)
          throw new Error('earliest rejection');
        if (file === inputs[0] || file === inputs[2]) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        if (file === inputs[0] && failing) throw first;
        return {
          ...metadata,
          isDefaultLibrary: file === inputs[3],
          isFromExternalLibrary: file === inputs[4],
        };
      } finally {
        finished.push(file);
      }
    }
  );

  await assert.rejects(
    snapshots.sourceFiles(state),
    (error) => error === first
  );
  assert.deepEqual(started, inputs.slice(0, 256));
  assert.deepEqual(finished.slice(-2), [inputs[0], inputs[2]]);
  assert.equal(finished.length, started.length);

  failing = false;
  const files = await snapshots.sourceFiles(state);
  assert.deepEqual(
    [...files],
    inputs.filter((_, i) => i !== 3 && i !== 4)
  );
});

test('default-library checks share one lookup per path, evict failures and respect merged declarations', async () => {
  const file = '/virtual/index.ts';
  const augmentation = '/virtual/augment.d.ts';
  const fields = Array.from({length: 70}, (_, i) => `field${i} = 0;`);
  const files = {
    [file]: `export class Example extends HTMLElement { ${fields.join('\n')} merged = 0; }`,
    [augmentation]: `import './index.js';
      declare module './index.js' { interface Example { merged: number; } }`,
  };
  await withSemanticTestProgram(files, async ({program, snapshotId}) => {
    const {collector} = createSnapshotServices({
      program,
      snapshotId,
      project: {id: 'library-lookup', currentDirectory: '/virtual'},
    });
    const path = (await program.getSourceFile(file))!.path;
    const mergedPath = (await program.getSourceFile(augmentation))!.path;
    const lookup = program.getSourceFileMetadataByPath.bind(program);
    const calls = new Map<PathKey, number>();
    vi.spyOn(program, 'getSourceFileMetadataByPath').mockImplementation(
      async (key: PathKey) => {
        const count = (calls.get(key) ?? 0) + 1;
        calls.set(key, count);
        if (key === path && count === 1)
          throw new Error('transient metadata failure');
        return lookup(key);
      }
    );

    await assert.rejects(
      collector.collectSourceFile(file),
      /transient metadata failure/
    );
    assert.equal(calls.get(path), 1);
    const [component] = await collector.collectSourceFile(file);
    assert.equal(component.members.length, 71);
    assert.equal(
      component.members.find((m) => m.memberName === 'merged')?.declaration
        .fileName,
      augmentation
    );
    assert.equal(calls.get(path), 2);
    assert.equal(calls.get(mergedPath), 1);
    assert.equal(calls.size, 3);

    for (const [key, count] of calls) assert.equal(count, key === path ? 2 : 1);
  });
});

test('a failed shared source read can retry and each member resolves its own declaration', async () => {
  const file = '/virtual/index.ts';
  const augmentation = '/virtual/members.d.ts';
  const files = {
    [file]: 'export class Card extends HTMLElement {}',
    [augmentation]: `import './index.js';
      declare module './index.js' { interface Card { alpha: string; beta: number; } }`,
  };
  await withSemanticTestProgram(files, async ({program, snapshotId}) => {
    const {collector} = createSnapshotServices({
      program,
      snapshotId,
      project: {id: 'shared-source', currentDirectory: '/virtual'},
    });
    const read = program.getSourceFileByPath.bind(program);
    let failing = true;
    let attempts = 0;
    vi.spyOn(program, 'getSourceFileByPath').mockImplementation(
      async (path: PathKey) => {
        if (path === augmentation && failing) {
          attempts++;
          await new Promise<void>((resolve) => setImmediate(resolve));
          throw new Error('injected shared source failure');
        }

        return read(path);
      }
    );

    await assert.rejects(
      collector.collectSourceFile(file),
      /injected shared source failure/
    );
    assert.equal(attempts, 1);
    failing = false;
    const [record] = await collector.collectSourceFile(file);
    for (const name of ['alpha', 'beta']) {
      const field = record.members.find(
        (member) => member.memberName === name
      )!;
      const {fileName, range} = field.declaration;
      assert.equal(fileName, augmentation);
      assert.ok(
        files[augmentation].slice(range.start, range.end).includes(name)
      );
    }
  });
});
