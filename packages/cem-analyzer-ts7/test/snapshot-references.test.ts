import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate} from 'node:timers/promises';

import {
  createDiscoverySession,
  type DiscoveryResult,
  type DiscoverySession,
  type SemanticReference,
} from '../dist/index.js';
import type {
  DiscoverySnapshot,
  SnapshotFactory,
} from '../dist/session/snapshot-factory.js';

function snapshotState(session: DiscoverySession): DiscoverySnapshot {
  return (session as unknown as {state: DiscoverySnapshot}).state;
}

const retained = '/virtual/retained.ts';
const changed = '/virtual/changed.ts';
const consumer = '/virtual/consumer.ts';
const files = [
  {
    fileName: retained,
    text: `class Base extends HTMLElement { count = 1; }
    export class Retained extends Base {
      get label(): number { return 1; }
      set label(value: string) {}
      run(value: number, flag?: boolean, ...rest: string[]) {}
    }
    customElements.define('x-retained', Retained);
    export class Sibling extends Base {}
    customElements.define('x-sibling', Sibling);`,
  },
  {
    fileName: changed,
    text: `export class Changed extends HTMLElement { count = 2; }
    customElements.define('x-changed', Changed);`,
  },
  {
    fileName: consumer,
    text: 'import {html} from "lit"; declare const value: number; html`<x-retained .count=${value}></x-retained>`;',
  },
];
const options = {
  mode: 'standalone' as const,
  currentDirectory: '/virtual',
  rootFiles: files.map((file) => file.fileName),
  files: [
    ...files,
    {
      fileName: '/virtual/node_modules/lit/package.json',
      text: JSON.stringify({name: 'lit', types: 'index.d.ts'}),
    },
    {
      fileName: '/virtual/node_modules/lit/index.d.ts',
      text: 'export declare function html(strings: TemplateStringsArray, ...values: unknown[]): unknown;',
    },
  ],
  retentionBound: 0,
};

function component(result: DiscoveryResult, fileName: string) {
  const record = result.components.find(
    (c) =>
      c.declarationEvidence.fileName === fileName &&
      c.declaration.name !== 'Sibling'
  );
  assert.ok(record);
  return record;
}

for (const reverse of [false, true]) {
  const order = reverse ? [changed, retained] : [retained, changed];

  test(`same-type references after an eager edit, first root ${order[0]}`, async (t) => {
    const session = await createDiscoverySession({
      ...options,
      rootFiles: [...order, consumer],
    });
    try {
      const result = await session.collect();
      const record = component(result, retained);
      const count = record.members.find((m) => m.memberName === 'count')!;
      const other = component(result, changed).members.find(
        (m) => m.memberName === 'count'
      )!;
      const label = record.members.find((m) => m.memberName === 'label')!;
      const run = record.members.find((m) => m.memberName === 'run')!;
      assert.ok(
        count.type &&
          other.type &&
          label.type &&
          label.writeType &&
          run.signature
      );
      const [template] = await session.extractTaggedTemplates(consumer);
      const expression = await session.getTypeAtRange(
        consumer,
        template.expressions[0].range
      );
      assert.ok(expression);
      assert.equal(await session.isAssignable(expression, count.type), true);
      assert.equal(
        await session.isAssignable(expression, label.writeType),
        false
      );
      const next = await session.update([
        {fileName: changed, text: files[1].text.replace('= 2', "= 'new'")},
      ]);
      assert.equal(component(next, retained), record);
      const {collector, semantics} = snapshotState(session);
      const collect = t.mock.method(collector, 'collectClassSemantics');
      await assert.rejects(
        session.getTypeText(run.signature),
        /different project or snapshot/
      );
      assert.equal(collect.mock.callCount(), 0);

      const [countText, readText, writeText, signature] = await Promise.all([
        session.getTypeText(count.type),
        session.getTypeText(label.type),
        session.getTypeText(label.writeType),
        semantics.handles.resolveOperationHandle(run.signature, 'signature'),
      ]);
      assert.deepEqual(
        [countText, readText, writeText],
        ['number', 'number', 'string']
      );
      assert.equal((await signature.getParameters())[0].name, 'value');
      assert.equal(collect.mock.callCount(), 1);
      await assert.rejects(
        session.getTypeText(expression),
        /different project or snapshot/
      );
      await assert.rejects(
        session.getTypeText(other.type),
        /different project or snapshot/
      );
    } finally {
      await session.dispose();
    }
  });

  test(`same-type lazy references after querying ${order[0]} first`, async () => {
    const session = await createDiscoverySession({
      ...options,
      eagerness: 'lazy',
    });
    try {
      const indexed = await session.collectScope(options.rootFiles);
      const [template] = await session.extractTaggedTemplates(consumer);
      const range = template.expressions[0].range;
      const early = reverse
        ? undefined
        : await session.getTypeAtRange(consumer, range);
      if (!reverse) assert.ok(early);
      const id = (file: string) =>
        component(indexed, file).declarationEvidence.id;
      assert.equal(
        await session.getMemberType(id(retained), 'count'),
        undefined
      );
      await session.enrich(order.map(id));
      const refs = new Map<string, SemanticReference>();
      for (const file of order) {
        const query = await session.getMemberType(id(file), 'count');
        assert.ok(query);
        refs.set(file, query.reference);
      }
      const read = await session.getMemberType(id(retained), 'label');
      const write = await session.getMemberWriteType(id(retained), 'label');
      assert.ok(read && write);
      const expression = await session.getTypeAtRange(consumer, range);
      assert.ok(expression);
      if (early) assert.equal(expression, early);
      assert.equal(
        await session.isAssignable(expression, read.reference),
        true
      );
      assert.equal(
        await session.isAssignable(expression, write.reference),
        false
      );
      const next = await session.update([
        {fileName: changed, text: files[1].text.replace('= 2', "= 'new'")},
      ]);
      assert.notEqual(indexed.snapshotId, next.snapshotId);
      assert.equal(await session.getTypeText(refs.get(retained)!), 'number');
      assert.equal(await session.getTypeText(write.reference), 'string');
      await assert.rejects(
        session.getTypeText(refs.get(changed)!),
        /different project or snapshot/
      );
      await assert.rejects(
        session.getTypeText(expression),
        /different project or snapshot/
      );
    } finally {
      await session.dispose();
    }
  });
}

test('scope expansion shares one lazy instance lookup across read, write and signature queries', async (t) => {
  const session = await createDiscoverySession({...options, eagerness: 'lazy'});
  try {
    const indexed = await session.collectScope([retained]);
    const id = component(indexed, retained).declarationEvidence.id;
    const siblingId = indexed.components.find(
      (c) => c.declaration.name === 'Sibling'
    )!.declarationEvidence.id;
    await session.enrich([id, siblingId]);
    const first = await session.getMemberType(id, 'count');
    const sibling = await session.getMemberType(siblingId, 'count');
    const repeated = await session.getMemberType(id, 'count');
    assert.ok(first && sibling && repeated);
    assert.notEqual(first.reference.id, sibling.reference.id);
    assert.equal(first.reference, repeated.reference);
    const write = await session.getMemberWriteType(id, 'label');
    const materialized = await session.materializeTypes();
    const record = component(materialized, retained);
    const signature = record.members.find(
      (m) => m.memberName === 'run'
    )?.signature;
    const read = record.members.find((m) => m.memberName === 'label')?.type;
    assert.ok(write && signature && read);

    const next = await session.collectScope([changed]);
    assert.notEqual(next.snapshotId, indexed.snapshotId);
    assert.equal(component(next, retained), record);
    const current = snapshotState(session);
    const lookup = t.mock.method(
      current.semantics.checker,
      'getSymbolOfDeclaration'
    );
    const collect = t.mock.method(current.collector, 'collectClassSemantics');
    const [readText, writeText, resolved] = await Promise.all([
      session.getTypeText(read),
      session.getTypeText(write.reference),
      current.semantics.handles.resolveOperationHandle(signature, 'signature'),
    ]);
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(collect.mock.callCount(), 0);
    assert.equal(readText, 'number');
    assert.equal(writeText, 'string');
    assert.equal((await resolved.getParameters())[0].name, 'value');
  } finally {
    await session.dispose();
  }
});

test('a late lazy query cannot register a stale reference after invalidation', async () => {
  const session = await createDiscoverySession({...options, eagerness: 'lazy'});
  const release = Promise.withResolvers<void>();
  try {
    const result = await session.collectScope([changed, retained]);
    const id = component(result, changed).declarationEvidence.id;
    await session.enrich([id]);
    const {memberTypes} = snapshotState(session);
    const query = memberTypes.getMemberTypeQuery.bind(memberTypes);
    const ready = Promise.withResolvers<void>();
    memberTypes.getMemberTypeQuery = async (...args) => {
      const value = await query(...args);
      ready.resolve();
      await release.promise;
      return value;
    };

    const pending = session.getMemberType(id, 'count');
    await ready.promise;
    await session.update([
      {fileName: changed, text: files[1].text.replace('= 2', "= 'new'")},
    ]);
    release.resolve();
    await assert.rejects(pending, /stale/);
    await session.enrich([id]);
    assert.equal((await session.getMemberType(id, 'count'))?.text, 'string');
  } finally {
    release.resolve();
    await session.dispose();
  }
});

for (const retentionBound of [0, 1]) {
  test(`comparison survives eviction with retentionBound ${retentionBound}`, async (t) => {
    const session = await createDiscoverySession({...options, retentionBound});
    const release = Promise.withResolvers<void>();
    try {
      const before = await session.collect();
      const count = component(before, changed).members.find(
        (m) => m.memberName === 'count'
      )!;

      const [template] = await session.extractTaggedTemplates(consumer);
      const range = template.expressions[0].range;
      const value = await session.getTypeAtRange(consumer, range);
      assert.ok(count.writeType && value);
      const {semantics, snapshot} = snapshotState(session);
      const dispose = t.mock.method(snapshot, 'dispose');
      const compare = semantics.isAssignable.bind(semantics);
      const ready = Promise.withResolvers<void>();
      semantics.isAssignable = async (source, target) => {
        ready.resolve();
        await release.promise;
        return compare(source, target);
      };

      const pending = session.isAssignable(value, count.writeType);
      await ready.promise;
      let after = before;
      for (let edit = 0; edit <= retentionBound; edit++) {
        after = await session.update([
          {
            fileName: changed,
            text: files[1].text.replace('= 2', `= 'edit ${edit}'`),
          },
        ]);
      }

      const earlyDisposals = dispose.mock.callCount();
      await assert.rejects(
        session.getTypeText(value),
        /different project or snapshot/
      );

      await assert.rejects(
        session.getTypeText(count.writeType),
        /different project or snapshot/
      );

      release.resolve();
      assert.equal(await pending, true);
      assert.equal(earlyDisposals, 0);
      assert.equal(dispose.mock.callCount(), 1);
      await assert.rejects(
        session.getTypeText(value),
        /different project or snapshot/
      );

      const fresh = await session.getTypeAtRange(consumer, range);
      const write = component(after, changed).members.find(
        (m) => m.memberName === 'count'
      )?.writeType;
      assert.ok(fresh && write);
      assert.equal(await session.isAssignable(fresh, write), false);
    } finally {
      release.resolve();
      await session.dispose();
    }
  });
}

test('shutdown waits for both readers of an evicted lazy snapshot, including cancellation', async (t) => {
  const session = await createDiscoverySession({...options, eagerness: 'lazy'});
  const first = Promise.withResolvers<void>();
  const last = Promise.withResolvers<void>();
  try {
    await session.collectScope([consumer]);
    const [template] = await session.extractTaggedTemplates(consumer);
    const range = template.expressions[0].range;
    const {snapshot, semantics} = snapshotState(session);
    const dispose = t.mock.method(snapshot, 'dispose');
    const lookup = semantics.getTypeAtRange.bind(semantics);
    const gates = [first, last];
    semantics.getTypeAtRange = async (...args) => {
      await gates.shift()!.promise;
      return lookup(...args);
    };

    const controller = new AbortController();
    const pending = session.getTypeAtRange(consumer, range);
    const cancelled = session.getTypeAtRange(consumer, range, {
      signal: controller.signal,
    });

    await session.collectScope([changed]);
    const closing = session.dispose();
    await assert.rejects(session.getTypeAtRange(consumer, range), /disposed/);
    first.resolve();
    assert.ok(await pending);
    assert.equal(dispose.mock.callCount(), 0);

    controller.abort(new Error('cancelled lookup'));
    last.resolve();
    await assert.rejects(cancelled, /cancelled lookup/);
    await closing;
    assert.equal(dispose.mock.callCount(), 1);
  } finally {
    first.resolve();
    last.resolve();
    await session.dispose();
  }
});

test('shutdown waits for eager collection during an overlay update', async (t) => {
  const session = await createDiscoverySession(options);
  const ready = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const {snapshots} = session as unknown as {snapshots: SnapshotFactory};
    const build = snapshots.build.bind(snapshots);
    const previous = t.mock.method(snapshotState(session).snapshot, 'dispose');
    let released = 0;
    snapshots.build = async (input) => {
      const next = await build(input);
      const dispose = next.snapshot.dispose.bind(next.snapshot);
      next.snapshot.dispose = async () => {
        released++;
        await dispose();
      };

      ready.resolve();
      await release.promise;
      return next;
    };

    const edit = session.update([
      {fileName: changed, text: files[1].text.replace('= 2', '= 3')},
    ]);

    await ready.promise;
    const closing = session.dispose();
    release.resolve();
    const [result] = await Promise.all([edit, closing]);
    assert.ok(component(result, changed));
    assert.equal(previous.mock.callCount(), 1);
    assert.equal(released, 1);
  } finally {
    release.resolve();
    await session.dispose();
  }
});

test('a failed boolean binding waits for the other lookup before releasing the checker', async (t) => {
  const session = await createDiscoverySession(options);
  const release = Promise.withResolvers<void>();
  try {
    const [template] = await session.extractTaggedTemplates(consumer);
    const value = await session.getTypeAtRange(
      consumer,
      template.expressions[0].range
    );
    assert.ok(value);
    const {snapshot, semantics} = snapshotState(session);
    const dispose = t.mock.method(snapshot, 'dispose');
    const resolve = semantics.resolveType.bind(semantics);
    let siblingFinished = false;
    semantics.resolveType = async (reference) => {
      if (reference === value) {
        await release.promise;
        await semantics.getTypeText(reference);
        siblingFinished = true;
      }

      return resolve(reference);
    };

    const binding = session.getTemplateBindingSemantics('lit');
    const failed = assert.rejects(
      binding.checkBooleanBinding({...value, projectId: 'foreign'}, value),
      /different project or snapshot/
    );

    const closing = session.dispose();
    await setImmediate();
    assert.equal(dispose.mock.callCount(), 0);

    release.resolve();
    await failed;
    assert.ok(siblingFinished);
    await closing;
    assert.equal(dispose.mock.callCount(), 1);
  } finally {
    release.resolve();
    await session.dispose();
  }
});
