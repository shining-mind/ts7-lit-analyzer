import assert from 'node:assert/strict';
import {vi, test} from 'vitest';
import {contextFor} from '../dist/project-context.js';

import {
  AnalysisCapability,
  capabilityStatus,
  createRegistrySession,
  findProperty,
  type DiscoverySession,
  type LazyDiscoverySession,
  type LazyRegistrySession,
  type RegistryView,
  type SemanticReference,
} from '../dist/index.js';

const fileName = '/virtual/index.ts';
const source = [
  'export class CountElement extends HTMLElement {',
  '  count: number = 0;',
  "  label: string = '';",
  '}',
  "customElements.define('x-count', CountElement);",
].join('\n');

function options(eagerness?: 'lazy') {
  return {
    mode: 'standalone' as const,
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [{fileName, text: source}],
    ...(eagerness ? {eagerness} : {}),
  };
}

function memberReference(
  view: RegistryView,
  tag: string,
  memberName: string
): SemanticReference {
  const record = view.byTagName(tag);
  assert.ok(record);
  const reference = record.members.find(
    (member) => member.memberName === memberName
  )?.type;
  assert.ok(reference, `missing reference for ${memberName}`);
  return reference;
}

test('registry session collects a single-project view and tracks it', async () => {
  const session = await createRegistrySession(options());
  try {
    const view = await session.collect();
    assert.equal(view.byTagName('x-count')?.declaration.name, 'CountElement');
    assert.equal(view.project.currentDirectory, '/virtual');
    assert.equal(session.current(), view);
    assert.equal(
      findProperty(view.byTagName('x-count')!, 'count')?.type?.text,
      'number'
    );
  } finally {
    await session.dispose();
  }
});

for (const eagerness of ['eager', 'lazy'] as const) {
  test(`${eagerness} registry views retain each unresolved import across edits`, async (t) => {
    const text = "import './missing.js';\nimport 'virtual:missing';";
    const config = {
      ...options(),
      files: [{fileName, text}],
      collectTiming: true,
    };
    const lazy =
      eagerness === 'lazy'
        ? await createRegistrySession({...config, eagerness})
        : undefined;
    const session = lazy ?? (await createRegistrySession(config));
    t.onTestFinished(() => session.dispose());

    const missing = (moduleSpecifier: string) => ({
      code: 'unresolved-module',
      fileName,
      moduleSpecifier,
      message: `Cannot resolve '${moduleSpecifier}' from '${fileName}'.`,
    });

    const initial = lazy
      ? await lazy.collectScope([fileName])
      : await session.collect();
    const replaced = await session.update([
      {fileName, text: text.replace('./missing.js', './other.js')},
    ]);
    const removed = await session.update([
      {fileName, text: "import 'virtual:missing';"},
    ]);

    assert.deepEqual(initial.issues, [
      missing('./missing.js'),
      missing('virtual:missing'),
    ]);
    assert.deepEqual(replaced.issues, [
      missing('./other.js'),
      missing('virtual:missing'),
    ]);
    assert.deepEqual(removed.issues, [missing('virtual:missing')]);
    assert.ok(typeof initial.moduleResolutionFallbackCount === 'number');
  });
}

test('overlay update produces a successor view while the old view is retained', async () => {
  const session = await createRegistrySession(options());
  try {
    const first = await session.collect();
    const updated = source.replace('count: number = 0', 'count: string = "x"');
    const second = await session.update([{fileName, text: updated}]);

    assert.ok(second.generation > first.generation);
    assert.notEqual(second.snapshotId, first.snapshotId);
    assert.equal(second.containsOverlays, true);
    assert.deepEqual(second.overlayFiles, [fileName]);
    assert.equal(
      findProperty(second.byTagName('x-count')!, 'count')?.type?.text,
      'string'
    );
    assert.equal(
      findProperty(first.byTagName('x-count')!, 'count')?.type?.text,
      'number'
    );
    assert.equal(session.current(), second);
  } finally {
    await session.dispose();
  }
});

test('assignability uses same-snapshot checker references', async () => {
  const session = await createRegistrySession(options());
  try {
    const view = await session.collect();
    const record = view.byTagName('x-count')!;
    const count = memberReference(view, 'x-count', 'count');
    const label = memberReference(view, 'x-count', 'label');

    assert.equal(await session.isAssignable(label, count), false);
    assert.equal(await session.isAssignable(count, count), true);
    assert.equal(
      await session.isAssignableToMember(label, record, 'count'),
      false
    );
    assert.equal(count.projectId, label.projectId);
    assert.equal(count.snapshotId, label.snapshotId);
  } finally {
    await session.dispose();
  }
});

test('eager member type queries return materialized text and reference', async () => {
  const session = await createRegistrySession(options());
  try {
    const view = await session.collect();
    const id = view.byTagName('x-count')!.declarationEvidence.id;
    const query = await session.memberType(id, 'count');
    assert.equal(query?.text, 'number');
    assert.ok(query?.reference);
  } finally {
    await session.dispose();
  }
});

test('forwards template extraction and expression semantics with validation', async () => {
  const templateSource = [
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;',
    "const value = 'bad';",
    'html`<x-count .count=${value}></x-count>`;',
    'export class CountElement extends HTMLElement { count: number = 0; }',
    "customElements.define('x-count', CountElement);",
  ].join('\n');
  const session = await createRegistrySession({
    ...options(),
    files: [{fileName, text: templateSource}],
  });

  try {
    const records = await session.extractTaggedTemplates(fileName);
    assert.equal(records.length, 1);
    const expression = records[0]!.expressions[0]!;
    assert.equal(
      templateSource.slice(expression.range.start, expression.range.end),
      'value'
    );

    const reference = await session.getTypeAtPosition(
      fileName,
      expression.range.start
    );
    assert.ok(reference);
    const view = await session.collect();
    await contextFor(session).read(view, async (access) => {
      assert.ok(await access.resolveType(reference));
      await assert.rejects(
        access.resolveType({...reference, id: 'forged'}),
        /reference|snapshot/i
      );
    });

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      session.extractTaggedTemplates(fileName, {signal: controller.signal}),
      /abort/i
    );
  } finally {
    await session.dispose();
  }
});

test('disposed session rejects further operations', async () => {
  const session = await createRegistrySession(options());
  await session.collect();
  await session.dispose();
  await assert.rejects(session.collect(), /disposed/i);
  await assert.rejects(session.update([]), /disposed/i);
  await assert.rejects(session.memberType('id', 'count'), /disposed/i);
});

test('lazy session surfaces not-collected semantics until enrichment', async () => {
  const session = (await createRegistrySession(
    options('lazy')
  )) as LazyRegistrySession;
  try {
    assert.deepEqual((await session.collect()).components(), []);
    const scoped = await session.collectScope([fileName]);
    const indexed = scoped.byTagName('x-count')!;
    assert.equal(
      capabilityStatus(indexed, AnalysisCapability.semantics),
      'not-collected'
    );

    const enriched = await session.enrich([indexed.declarationEvidence.id]);
    const record = enriched.byTagName('x-count')!;
    assert.equal(
      capabilityStatus(record, AnalysisCapability.semantics),
      'complete'
    );
    const query = await session.memberType(
      record.declarationEvidence.id,
      'count'
    );
    assert.equal(query?.text, 'number');
  } finally {
    await session.dispose();
  }
});

test('cancelled collection and update preserve the current registry view', async () => {
  const first = await createRegistrySession(options());
  const controller = new AbortController();
  const reason = new Error('cancel registry collection');
  try {
    const pending = first.collect({signal: controller.signal});
    controller.abort(reason);
    await assert.rejects(pending, (error) => error === reason);
    assert.equal(first.current(), undefined);
    assert.ok(await first.collect());
  } finally {
    await first.dispose();
  }

  const second = await createRegistrySession(options());
  const update = new AbortController();
  const updateReason = new Error('cancel registry update');
  try {
    const before = await second.collect();
    const pending = second.update(
      [
        {
          fileName,
          text: source.replace('count: number = 0', 'count: string = "x"'),
        },
      ],
      {signal: update.signal}
    );
    update.abort(updateReason);
    await assert.rejects(pending, (error) => error === updateReason);
    assert.strictEqual(second.current(), before);
  } finally {
    await second.dispose();
  }
});

test('cancelled lazy semantic query does not replace the view', async () => {
  const session = (await createRegistrySession(
    options('lazy')
  )) as LazyRegistrySession;
  const controller = new AbortController();
  const reason = new Error('cancel registry query');
  try {
    const scoped = await session.collectScope([fileName]);
    const id = scoped.byTagName('x-count')!.declarationEvidence.id;
    const before = await session.enrich([id]);
    const pending = session.memberType(id, 'count', {
      signal: controller.signal,
    });
    controller.abort(reason);
    await assert.rejects(pending, (error) => error === reason);
    assert.strictEqual(session.current(), before);
    assert.equal((await session.memberType(id, 'count'))?.text, 'number');
  } finally {
    await session.dispose();
  }
});

test('overlay removal applies a successor with restored provenance', async () => {
  const session = await createRegistrySession(options());
  try {
    await session.update([
      {
        fileName,
        text: source.replace('count: number = 0', 'count: string = "x"'),
      },
    ]);
    const removed = await session.removeOverlays([fileName]);
    assert.equal(removed.containsOverlays, false);
    assert.deepEqual(removed.overlayFiles, []);
    assert.equal(
      findProperty(removed.byTagName('x-count')!, 'count')?.type?.text,
      'number'
    );
    assert.equal(session.current(), removed);
  } finally {
    await session.dispose();
  }
});

test('timing access is opt-in and forwards reset', async () => {
  const disabled = await createRegistrySession(options());
  try {
    await disabled.collect();
    const timing = await disabled.getTimingInfo();
    assert.equal(timing.enabled, false);
    assert.equal(timing.totals.requestCount, 0);
  } finally {
    await disabled.dispose();
  }

  const enabled = await createRegistrySession({
    ...options(),
    collectTiming: true,
  });
  try {
    await enabled.collect();
    const before = await enabled.getTimingInfo();
    assert.equal(before.enabled, true);
    assert.ok(before.totals.requestCount > 0);
    assert.ok(before.totals.bytesReceived > 0);
    await enabled.resetTimingInfo();
    const after = await enabled.getTimingInfo();
    assert.ok(after.totals.requestCount < before.totals.requestCount);
  } finally {
    await enabled.dispose();
  }
});

function afterOperation<Args extends unknown[], Result>(
  operation: (...args: Args) => Promise<Result>,
  callback: () => void
) {
  return async (...args: Args) => {
    const result = await operation(...args);
    callback();
    return result;
  };
}

function assertSameState(actual: RegistryView, expected: RegistryView): void {
  assert.equal(actual.snapshotId, expected.snapshotId);
  assert.equal(actual.generation, expected.generation);
  assert.equal(actual.containsOverlays, expected.containsOverlays);
  assert.deepEqual(actual.overlayFiles, expected.overlayFiles);
}

for (const [action, initialized] of [
  ['collectScope', false],
  ['update', false],
  ['removeOverlays', false],
  ['update', true],
  ['removeOverlays', true],
] as const) {
  const stage = initialized ? 'active' : 'cold';
  for (const phase of ['before commit', 'after commit'] as const) {
    test(`${stage} lazy ${action} cancellation ${phase} keeps registry and engine consistent`, async () => {
      const session = await createRegistrySession({
        ...options(),
        eagerness: 'lazy',
      });
      const controller = new AbortController();
      const reason = new Error('cancel ' + phase);
      const signal = controller.signal;
      const overlay = {fileName, text: source.replace('x-count', 'x-updated')};

      try {
        if (initialized) await session.collectScope([fileName]);
        if (action === 'removeOverlays') await session.update([overlay]);
        const before = await session.collect();
        const abort = () => {
          if (phase === 'before commit') {
            assert.equal(session.current(), before);
          } else {
            assert.ok(session.current()!.generation > before.generation);
          }
          controller.abort(reason);
        };

        // Observe both sides of the synchronous context and view commit.
        const {engine} = session as unknown as {
          engine: LazyDiscoverySession & {
            refreshIndex(state: unknown): Promise<void>;
            initialPrograms: {invalidate(): Promise<void>};
          };
        };
        if (
          phase === 'before commit' &&
          !initialized &&
          action !== 'collectScope'
        ) {
          const cache = engine.initialPrograms;
          cache.invalidate = afterOperation(
            cache.invalidate.bind(cache),
            abort
          );
        } else if (phase === 'before commit') {
          engine.refreshIndex = afterOperation(
            engine.refreshIndex.bind(engine),
            abort
          );
        } else if (action === 'collectScope') {
          engine.collectScope = afterOperation(
            engine.collectScope.bind(engine),
            abort
          );
        } else if (action === 'update') {
          engine.update = afterOperation(engine.update.bind(engine), abort);
        } else {
          engine.removeOverlays = afterOperation(
            engine.removeOverlays.bind(engine),
            abort
          );
        }

        const pending =
          action === 'update'
            ? session.update([overlay], {signal})
            : session[action]([fileName], {signal});
        if (phase === 'before commit') {
          await assert.rejects(pending, (error) => error === reason);
          assert.equal(session.current(), before);
          assertSameState(await session.collect(), before);
        } else {
          const result = await pending;
          assert.equal(session.current(), result);
          assert.ok(result.generation > before.generation);
          const scoped = initialized || action === 'collectScope';
          if (scoped) assert.notEqual(result.snapshotId, before.snapshotId);
          else assert.equal(result.snapshotId, '');
          assert.equal(result.containsOverlays, action === 'update');
          assert.deepEqual(
            result.overlayFiles,
            action === 'update' ? [fileName] : []
          );
          if (scoped) {
            assert.ok(
              result.byTagName(action === 'update' ? 'x-updated' : 'x-count')
            );
          } else {
            assert.deepEqual(result.components(), []);
          }
          assertSameState(await session.collect(), result);
        }
        assert.equal(signal.reason, reason);
      } finally {
        await session.dispose();
      }
    });
  }
}

test('read-only collection rejects cancellation after the engine returns', async () => {
  const session = await createRegistrySession(options());
  const controller = new AbortController();
  const reason = new Error('cancel collection before publication');
  try {
    const before = await session.collect();
    const {engine} = session as unknown as {engine: DiscoverySession};
    engine.collect = afterOperation(engine.collect.bind(engine), () =>
      controller.abort(reason)
    );
    await assert.rejects(
      session.collect({signal: controller.signal}),
      (error) => error === reason
    );
    assert.equal(session.current(), before);
    assertSameState(await session.collect(), before);
  } finally {
    await session.dispose();
  }
});

for (const retentionBound of [0, 1]) {
  test(`core reads share TS7 timing and survive eviction at bound ${retentionBound}`, async () => {
    const session = await createRegistrySession({
      ...options(),
      collectTiming: true,
      retentionBound,
    });
    const release = Promise.withResolvers<void>();
    try {
      const view = await session.collect();
      const context = contextFor(session);
      const ref = memberReference(view, 'x-count', 'count');
      const engine = (
        session as unknown as {
          engine: {state: {snapshot: {dispose(): Promise<void>}}};
        }
      ).engine;
      const dispose = vi.spyOn(engine.state.snapshot, 'dispose');
      await session.resetTimingInfo();
      const start = await session.getTimingInfo();
      await context.read(view, async (access) => {
        const type = await access.resolveType(ref);
        assert.equal(await access.checker.typeToString(type), 'number');
      });
      const end = await session.getTimingInfo();
      assert.equal(end.totals.requestCount - start.totals.requestCount, 1);

      const pending = context.read(view, async (access) => {
        await release.promise;
        const text = await access.checker.typeToString(
          await access.resolveType(ref)
        );
        assert.throws(() => access.assertCurrent(), /superseded/);
        return text;
      });

      for (let index = 0; index <= retentionBound; index++) {
        const successor = await session.update([
          {fileName, text: source.replace('= 0', `= ${index + 1}`)},
        ]);
        assert.equal(session.current(), successor);
        await context.read(successor, async (access) => access.assertCurrent());
      }

      await assert.rejects(
        context.read(view, async () => {}),
        /superseded/
      );
      const closing = session.dispose();
      assert.equal(session.dispose(), closing);
      assert.equal(dispose.mock.calls.length, 0);
      release.resolve();
      assert.equal(await pending, 'number');
      await closing;
      assert.equal(dispose.mock.calls.length, 1);
    } finally {
      release.resolve();
      await session.dispose();
    }
  });
}
