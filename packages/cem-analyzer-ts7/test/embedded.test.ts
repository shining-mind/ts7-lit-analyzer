import assert from 'node:assert/strict';
import {vi, test} from 'vitest';
import {setImmediate} from 'node:timers/promises';
import {API, type CreateSnapshotParams} from 'typescript/async';

import {
  createDiscoverySession,
  type DiscoveryOptions,
  type DiscoveryResult,
  type LazyDiscoverySession,
} from '../dist/index.js';
import {
  createEmbeddedDiscovery,
  ProjectContext,
  type SnapshotAccess,
} from '../dist/embedded.js';
import type {
  DiscoverySnapshot,
  SnapshotFactory,
} from '../dist/session/snapshot-factory.js';

const root = '/virtual/main.ts';
const component = '/virtual/widget.ts';
const files = [
  {fileName: '/virtual/tsconfig.json', text: '{"files":["main.ts"]}'},
  {fileName: root, text: "import './widget.js'; const value = 'ok'; value;"},
  {
    fileName: component,
    text: `
    /** @csspart label - Label */
    export class Widget extends HTMLElement {
      get count(): number { return 1; }
      set count(input: string) {}
      run() {}
      render() { return '<span part="icon"></span>'; }
    }
    customElements.define('x-widget', Widget);
  `,
  },
];

function options(consumer = false): DiscoveryOptions {
  return {
    ...(consumer
      ? ({mode: 'consumer', configFileName: 'tsconfig.json'} as const)
      : ({mode: 'standalone', rootFiles: [root]} as const)),
    currentDirectory: '/virtual',
    files,
  };
}

function records(result: DiscoveryResult) {
  return JSON.parse(
    JSON.stringify([result.components, result.issues], (key, value) =>
      value === result.project.id || key === 'snapshotId' ? undefined : value
    )
  );
}

for (const consumer of [false, true]) {
  for (const lazy of [false, true]) {
    const input = options(consumer);
    test(`embedded and self-managed discovery agree for ${input.mode}, lazy=${lazy}`, async (t) => {
      const client = new API({cwd: '/virtual', runExternalCode: false});
      const close = vi.spyOn(client, 'close');
      const context = new ProjectContext(client, 0);
      t.onTestFinished(() => context.dispose());
      const settings = {
        ...input,
        eagerness: lazy ? ('lazy' as const) : ('eager' as const),
      };
      const standalone = await createDiscoverySession(settings);
      t.onTestFinished(() => standalone.dispose());
      const embedded = await createEmbeddedDiscovery(settings, context);

      if (lazy) {
        assert.equal((await embedded.collect()).snapshotId, '');
        for (const session of [
          standalone,
          embedded,
        ] as LazyDiscoverySession[]) {
          const scoped = await session.collectScope([root]);
          await session.enrich(
            scoped.components.map((record) => record.declarationEvidence.id)
          );
          await session.materializeTypes();
        }
      }

      const result = await embedded.collect();
      assert.deepEqual(records(result), records(await standalone.collect()));
      const widget = result.components.find(
        (record) => record.declaration.tagName === 'x-widget'
      )!;
      assert.deepEqual(
        widget.declaration.cssParts?.map((part) => part.name),
        ['label']
      );
      const count = widget.members.find(
        (member) => member.memberName === 'count'
      )!;
      const id = widget.declarationEvidence.id;
      const write = lazy
        ? (
            await (embedded as LazyDiscoverySession).getMemberWriteType(
              id,
              'count'
            )
          )?.reference
        : count.writeType;
      const read = lazy
        ? (await (embedded as LazyDiscoverySession).getMemberType(id, 'count'))
            ?.reference
        : count.type;
      assert.ok(write && read);
      const signature = widget.members.find(
        (member) => member.memberName === 'run'
      )!.signature!;
      const state = (embedded as unknown as {state: DiscoverySnapshot}).state;
      const dispose = vi.spyOn(state.snapshot, 'dispose');
      const original = await standalone.collect();
      const foreign = lazy
        ? (
            await (standalone as LazyDiscoverySession).getMemberType(
              id,
              'count'
            )
          )?.reference
        : original.components
            .find((record) => record.declaration.tagName === 'x-widget')!
            .members.find((member) => member.memberName === 'count')!.type;
      assert.ok(foreign && signature);
      let expired!: SnapshotAccess;

      await context.read(result, async (access) => {
        expired = access;
        assert.equal(access.program, state.project.program);
        assert.equal(access.checker, state.semantics.checker);
        const start = files[1].text.lastIndexOf('value');
        const node = await access.expressionNode(root, {start, end: start + 5});
        assert.ok(node);
        const value = await access.checker.getTypeAtLocation(node);
        assert.ok(value);
        assert.equal(
          await access.checker.isTypeAssignableTo(
            value,
            await access.resolveType(write)
          ),
          true
        );
        assert.equal(
          await access.checker.isTypeAssignableTo(
            value,
            await access.resolveType(read)
          ),
          false
        );
        await assert.rejects(
          access.resolveType(signature),
          /reference|snapshot/i
        );
        await assert.rejects(access.resolveType(foreign), /project|snapshot/i);
      });

      assert.throws(() => expired.checker, /expired/);
      assert.throws(() => expired.program, /expired/);
      await assert.rejects(expired.resolveType(write), /expired/);
      await assert.rejects(
        context.read(original, async () => {}),
        /superseded/
      );
      await Promise.all([embedded.dispose(), embedded.dispose()]);
      await assert.rejects(embedded.collect(), /disposed/);
      assert.equal(dispose.mock.calls.length, 0);
      assert.equal(close.mock.calls.length, 0);
      await context.read(result, async (access) => {
        assert.ok(await access.program.getSourceFile(root));
      });
      await Promise.all([context.dispose(), context.dispose()]);
      assert.equal(dispose.mock.calls.length, 1);
      assert.equal(close.mock.calls.length, 1);
    });
  }
}

test('failed embedded initialization leaves client cleanup to the owner', async () => {
  const client = new API({cwd: '/virtual', runExternalCode: false});
  const close = vi.spyOn(client, 'close');
  const context = new ProjectContext(client);
  try {
    const snapshots: {
      createSnapshot(
        params: CreateSnapshotParams
      ): Promise<import('typescript/async').Snapshot>;
    } = client;
    vi.spyOn(snapshots, 'createSnapshot').mockImplementation(async () => {
      throw new Error('injected initialization failure');
    });
    await assert.rejects(
      createEmbeddedDiscovery(options(), context),
      /injected initialization failure/
    );
    assert.equal(close.mock.calls.length, 0);
  } finally {
    await context.dispose();
  }
  assert.equal(close.mock.calls.length, 1);
});

test('failed replacement releases the candidate and preserves the published snapshot', async (t) => {
  const context = new ProjectContext(
    new API({cwd: '/virtual', runExternalCode: false}),
    0
  );
  t.onTestFinished(() => context.dispose());
  const engine = await createEmbeddedDiscovery(options(), context);
  const initial = await engine.collect();
  const {snapshots} = engine as unknown as {snapshots: SnapshotFactory};
  const sourceFiles = snapshots.sourceFiles.bind(snapshots);
  let releases = 0;
  snapshots.sourceFiles = async (candidate) => {
    const dispose = candidate.snapshot.dispose.bind(candidate.snapshot);
    candidate.snapshot.dispose = async () => {
      releases++;
      await dispose();
    };
    throw new Error('injected failure after graph expansion');
  };
  await assert.rejects(
    engine.update([{fileName: root, text: 'export {}'}]),
    /injected failure/
  );
  assert.equal(releases, 1);
  assert.equal(await engine.collect(), initial);
  await context.read(initial, async (access) => access.assertCurrent());
  snapshots.sourceFiles = sourceFiles;
  assert.equal(
    (await engine.update([{fileName: root, text: 'export {}'}])).components
      .length,
    0
  );
  assert.equal(
    (await engine.removeOverlays([root])).components.length,
    initial.components.length
  );
  await assert.rejects(
    context.read(initial, async () => {}),
    /superseded/
  );
});

for (const stage of ['eager program', 'lazy configuration'] as const) {
  test(`owner shutdown drains the pending ${stage} before closing TS7`, async () => {
    const client = new API({cwd: '/virtual', runExternalCode: false});
    const context = new ProjectContext(client, 0);
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const events: string[] = [];
    const create = client.createSnapshot.bind(client);
    const snapshots: {
      createSnapshot(
        params: CreateSnapshotParams
      ): Promise<import('typescript/async').Snapshot>;
    } = client;
    vi.spyOn(snapshots, 'createSnapshot').mockImplementation(
      async (params: CreateSnapshotParams) => {
        entered.resolve();
        await release.promise;
        const snapshot = await create(params);
        const dispose = snapshot.dispose.bind(snapshot);
        snapshot.dispose = async () => {
          await dispose();
          events.push('released');
        };
        return snapshot;
      }
    );
    const close = client.close.bind(client);
    client.close = async () => {
      events.push('closed');
      await close();
    };
    const commit = vi.spyOn(context as unknown as {commit(): void}, 'commit');
    const lazy = stage === 'lazy configuration';
    const opening = createEmbeddedDiscovery(
      {
        ...options(lazy),
        eagerness: lazy ? 'lazy' : 'eager',
        files: [{fileName: root, text: 'export {};'}, files[0]],
      },
      context
    );
    try {
      await Promise.race([
        entered.promise,
        opening.then(() => assert.fail('expected a pending snapshot')),
      ]);
      const closing = context.dispose();
      assert.equal(context.dispose(), closing);
      await setImmediate();
      assert.deepEqual(events, []);
      release.resolve();
      await Promise.all([assert.rejects(opening, /disposed/i), closing]);
      assert.equal(commit.mock.calls.length, 0);
      assert.deepEqual(events, ['released', 'closed']);
    } finally {
      release.resolve();
      await Promise.allSettled([opening, context.dispose()]);
    }
  });
}
