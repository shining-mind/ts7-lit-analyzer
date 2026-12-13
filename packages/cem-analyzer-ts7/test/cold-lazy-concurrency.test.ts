import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {DiscoveryResult} from '../dist/contracts.js';
import type {InitialProgramCache} from '../dist/session/initial-program.js';
import {
  createDiscoverySession,
  type DiscoveryOptions,
  type LazyDiscoverySession,
} from '../dist/session/index.js';
import type {SnapshotFactory} from '../dist/session/snapshot-factory.js';

const fileName = '/virtual/root.ts';
const localFile = '/virtual/local.ts';
const plain = 'declare const html: any; html`<p>old</p>`;';
const edited = plain.replace('old', 'edited');
const updated = plain.replace('old', 'new');

function options(withImport = false): DiscoveryOptions & {eagerness: 'lazy'} {
  return {
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/virtual',
    rootFiles: [fileName],
    files: [
      {
        fileName,
        text: withImport ? `import './local.js';\n${plain}` : plain,
      },
      {fileName: localFile, text: 'export const value = 1;'},
    ],
  };
}

function deferred(): {promise: Promise<void>; resolve(): void} {
  let resolve!: () => void;
  const promise = new Promise<void>((accept) => {
    resolve = accept;
  });
  return {promise, resolve};
}

async function templateText(session: LazyDiscoverySession): Promise<string> {
  const [record] = await session.extractTaggedTemplates(fileName);
  assert.ok(record);
  const text = record.staticSegments[0]?.cookedText;
  assert.ok(text);
  return text;
}

function trackInitialDisposals(
  session: LazyDiscoverySession
): Map<string, number> {
  const {snapshots} = session as unknown as {snapshots: SnapshotFactory};
  const createInitialProgram = snapshots.createInitialProgram.bind(snapshots);
  const disposals = new Map<string, number>();
  snapshots.createInitialProgram = async (overlays) => {
    const initial = await createInitialProgram(overlays);
    const dispose = initial.snapshot.dispose.bind(initial.snapshot);
    const id = String(initial.snapshot.id);
    initial.snapshot.dispose = async () => {
      disposals.set(id, (disposals.get(id) ?? 0) + 1);
      return dispose();
    };
    return initial;
  };
  return disposals;
}

function assertDisposedOnce(disposals: Map<string, number>): void {
  assert.ok(disposals.size > 0);
  for (const count of disposals.values()) {
    assert.equal(count, 1);
  }
}

test('concurrent cold extraction commits one usable snapshot', async () => {
  for (const withImport of [false, true]) {
    const session = await createDiscoverySession(options(withImport));
    const disposals = trackInitialDisposals(session);

    try {
      assert.deepEqual(
        await Promise.all([templateText(session), templateText(session)]),
        ['<p>old</p>', '<p>old</p>']
      );
      assert.equal(await templateText(session), '<p>old</p>');
      await session.update([{fileName, text: updated}]);
      assert.equal(await templateText(session), '<p>new</p>');
    } finally {
      await session.dispose();
    }

    assertDisposedOnce(disposals);
  }
});

test('cold scope preserves a validation reader and its snapshot ownership', async () => {
  for (const withImport of [false, true]) {
    for (const action of ['normal', 'cancel', 'invalidate'] as const) {
      const session = await createDiscoverySession(options(withImport));
      const disposals = trackInitialDisposals(session);
      const internals = session as unknown as {
        snapshots: SnapshotFactory;
        refreshIndex(state: unknown): Promise<void>;
      };
      const reached = deferred();
      const proceed = deferred();
      const sourceFiles = internals.snapshots.sourceFiles.bind(
        internals.snapshots
      );
      let first = true;
      internals.snapshots.sourceFiles = async (...args) => {
        if (first) {
          first = false;
          reached.resolve();
          await proceed.promise;
        }
        return sourceFiles(...args);
      };
      const controller = new AbortController();
      const reason = new Error('cancel initial scope');
      const refreshIndex = internals.refreshIndex.bind(internals);
      let firstRefresh = true;
      internals.refreshIndex = async (...args) => {
        await refreshIndex(...args);
        if (firstRefresh) {
          firstRefresh = false;
          if (action === 'cancel') {
            controller.abort(reason);
          } else if (action === 'invalidate') {
            await session.update([{fileName, text: edited}]);
          }
        }
      };

      try {
        const validationPromise = session.validateProjectSourceFile(
          withImport ? localFile : fileName
        );
        await reached.promise;
        const scopeOutcome = await session
          .collectScope([fileName], {signal: controller.signal})
          .then(
            (result) => ({result}),
            (error: unknown) => ({error})
          );
        proceed.resolve();
        assert.equal(await validationPromise, true);

        if (action === 'normal') {
          assert.ok('result' in scopeOutcome);
          assert.ok(scopeOutcome.result.snapshotId);
        } else {
          assert.ok('error' in scopeOutcome);
          if (action === 'cancel') {
            assert.equal(scopeOutcome.error, reason);
          } else {
            assert.match(String(scopeOutcome.error), /stale/i);
          }
        }

        assert.equal(
          await templateText(session),
          action === 'invalidate' ? '<p>edited</p>' : '<p>old</p>',
          `${withImport ? 'import' : 'no-import'} ${action}`
        );
        await session.update([{fileName, text: updated}]);
        assert.equal(await templateText(session), '<p>new</p>');
      } finally {
        proceed.resolve();
        await session.dispose();
      }

      assertDisposedOnce(disposals);
    }
  }
});

test('an update immediately after initial consumption sees published state', async () => {
  const session = await createDiscoverySession(options());
  const {initialPrograms} = session as unknown as {
    initialPrograms: InitialProgramCache;
  };
  const consume = initialPrograms.consume.bind(initialPrograms);
  let pending: Promise<DiscoveryResult> | undefined;
  initialPrograms.consume = (lease) => {
    const consumed = consume(lease);
    queueMicrotask(() => {
      pending = session.update([{fileName, text: updated}]);
    });
    return consumed;
  };

  try {
    await session.collectScope([fileName]);
    assert.ok(pending);
    await pending;
    assert.equal(await templateText(session), '<p>new</p>');
  } finally {
    await session.dispose();
  }
});

test('cancelled cold overlay changes preserve the previous content', async () => {
  for (const action of ['update', 'remove'] as const) {
    const session = await createDiscoverySession({
      ...options(),
      ...(action === 'remove' ? {overlays: [{fileName, text: updated}]} : {}),
    });

    try {
      await session.validateProjectSourceFile(fileName);
      const controller = new AbortController();
      const reason = new Error(`cancel cold ${action}`);
      const pending =
        action === 'update'
          ? session.update([{fileName, text: updated}], {
              signal: controller.signal,
            })
          : session.removeOverlays([fileName], {signal: controller.signal});
      controller.abort(reason);
      await assert.rejects(pending, (error) => error === reason);

      const view = await session.collect();
      assert.equal(view.containsOverlays, action === 'remove');
      assert.equal(
        await templateText(session),
        action === 'remove' ? '<p>new</p>' : '<p>old</p>'
      );
    } finally {
      await session.dispose();
    }
  }
});

test('cancelled validation does not publish project source files', async () => {
  const session = await createDiscoverySession(options(true));

  try {
    assert.throws(
      () => session.isProjectSourceFile(localFile),
      /not initialized/i
    );
    const controller = new AbortController();
    const reason = new Error('cancel validation');
    const pending = session.validateProjectSourceFile(localFile, {
      signal: controller.signal,
    });
    controller.abort(reason);
    await assert.rejects(pending, (error) => error === reason);
    assert.throws(
      () => session.isProjectSourceFile(localFile),
      /not initialized/i
    );
  } finally {
    await session.dispose();
  }
});
