import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {DiscoveryResult} from '../dist/contracts.js';
import type {InitialProgramCache} from '../dist/session/initial-program.js';
import {
  createDiscoverySession,
  type StandaloneDiscoveryOptions,
  type LazyDiscoverySession,
} from '../dist/session/index.js';
import type {SnapshotFactory} from '../dist/session/snapshot-factory.js';

const fileName = '/virtual/root.ts';
const localFile = '/virtual/local.ts';
const plain = 'declare const html: any; html`<p>old</p>`;';
const edited = plain.replace('old', 'edited');
const updated = plain.replace('old', 'new');

function options(
  withImport = false
): StandaloneDiscoveryOptions & {eagerness: 'lazy'} {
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

for (const action of ['update', 'remove'] as const) {
  for (const read of ['extract', 'scope', 'validate'] as const) {
    test(`cold ${read} observes an earlier pending overlay ${action}`, async () => {
      const session = await createDiscoverySession({
        ...options(),
        overlays: action === 'remove' ? [{fileName, text: updated}] : [],
      });
      const expected = action === 'remove' ? '<p>old</p>' : '<p>new</p>';

      try {
        const change =
          action === 'remove'
            ? session.removeOverlays([fileName])
            : session.update([{fileName, text: updated}]);
        if (read === 'validate') await Promise.resolve();
        const request =
          read === 'validate'
            ? session.validateProjectSourceFile(fileName)
            : read === 'scope'
              ? session.collectScope([fileName])
              : templateText(session);
        const [, result] = await Promise.all([change, request]);

        if (read === 'extract') assert.equal(result, expected);
        if (read === 'validate') assert.equal(result, true);
        assert.equal(
          (await session.collect()).containsOverlays,
          action === 'update'
        );
        assert.equal(await templateText(session), expected);
        assert.equal(await templateText(session), expected);

        await session.update([{fileName, text: edited}]);
        assert.equal(await templateText(session), '<p>edited</p>');
      } finally {
        await session.dispose();
      }
    });
  }
}

test('removal checks active overlays after earlier queued writes', async () => {
  for (const stage of ['cold', 'validated', 'warm']) {
    const session = await createDiscoverySession(options());
    try {
      if (stage === 'validated')
        await session.validateProjectSourceFile(fileName);
      if (stage === 'warm') await templateText(session);

      const [added, removed] = await Promise.all([
        session.update([{fileName, text: updated}]),
        session.removeOverlays([fileName]),
      ]);

      assert.ok(added.containsOverlays);
      assert.equal(removed.containsOverlays, false);
      assert.equal((await session.collect()).containsOverlays, false, stage);
      assert.equal(await templateText(session), '<p>old</p>', stage);
    } finally {
      await session.dispose();
    }
  }
});

test('abort after queue admission preserves validated imports and overlay content', async () => {
  for (const remove of [false, true]) {
    const imported = "import './local.js';\n" + updated;
    const session = await createDiscoverySession({
      ...options(!remove),
      overlays: remove ? [{fileName, text: imported}] : [],
    });
    const controller = new AbortController();
    const reason = new Error('cancel admitted change');

    try {
      assert.equal(await session.validateProjectSourceFile(localFile), true);
      const {initialPrograms} = session as unknown as {
        initialPrograms: InitialProgramCache;
      };
      const invalidate = initialPrograms.invalidate.bind(initialPrograms);
      initialPrograms.invalidate = async () => {
        await invalidate();
        controller.abort(reason);
      };
      const pending = remove
        ? session.removeOverlays([fileName], {signal: controller.signal})
        : session.update([{fileName, text: edited}], {
            signal: controller.signal,
          });
      await assert.rejects(pending, (error) => error === reason);

      assert.equal(session.isProjectSourceFile(localFile), true);
      assert.equal((await session.collect()).containsOverlays, remove);
      assert.equal(
        await templateText(session),
        remove ? '<p>new</p>' : '<p>old</p>'
      );
      await session.update([{fileName, text: edited}]);
      assert.equal(await templateText(session), '<p>edited</p>');
    } finally {
      await session.dispose();
    }
  }
});

test('a stale cold builder releases its initial snapshot exactly once', async () => {
  for (const withImport of [false, true]) {
    const session = await createDiscoverySession(options(withImport));
    const disposals = trackInitialDisposals(session);
    const internals = session as unknown as {
      refreshIndex(state: unknown): Promise<void>;
    };
    const refreshIndex = internals.refreshIndex.bind(internals);
    internals.refreshIndex = async (state) => {
      internals.refreshIndex = refreshIndex;
      await refreshIndex(state);
      await session.update([{fileName, text: edited}]);
    };

    try {
      await assert.rejects(session.collectScope([fileName]), /stale/i);
      assert.equal(await templateText(session), '<p>edited</p>');
    } finally {
      await session.dispose();
    }
    assertDisposedOnce(disposals);
  }
});

test('active scope expansion and import removal commit in request order', async () => {
  for (const editFirst of [true, false]) {
    const session = await createDiscoverySession(options(true));
    try {
      await session.collectScope([fileName]);
      const edit = () => session.update([{fileName, text: edited}]);
      const expand = () => session.collectScope([localFile]);
      if (editFirst) {
        const [, valid] = await Promise.all([
          edit(),
          session.validateProjectSourceFile(localFile),
          assert.rejects(expand(), /project source/i),
          assert.rejects(
            session.extractTaggedTemplates(localFile),
            /project source/i
          ),
        ]);
        assert.equal(valid, false);
      } else {
        await Promise.all([expand(), edit()]);
      }
      assert.equal(session.isProjectSourceFile(localFile), false);
      assert.equal(await session.validateProjectSourceFile(localFile), false);
      assert.equal(await templateText(session), '<p>edited</p>');
    } finally {
      await session.dispose();
    }
  }
});

test('queued removal drops only the import lost from a multi-root project', async () => {
  const otherRoot = '/virtual/other.ts';
  const shared = '/virtual/shared.ts';
  const editedRoot = "import './shared.js'; import './local.js';\n" + edited;
  const setup = options();
  const session = await createDiscoverySession({
    ...setup,
    rootFiles: [fileName, otherRoot],
    files: [
      ...setup.files!,
      {fileName: otherRoot, text: "import './shared.js';"},
      {fileName: shared, text: 'export const shared = 1;'},
    ],
    overlays: [{fileName, text: editedRoot}],
  });

  try {
    await session.collectScope([fileName, otherRoot, shared, localFile]);
    assert.equal(await templateText(session), '<p>edited</p>');
    const [removed, retained] = await Promise.all([
      session.removeOverlays([fileName]),
      session.collectScope([fileName, otherRoot, shared]),
    ]);
    assert.equal(removed.containsOverlays, false);
    assert.equal(retained.snapshotId, removed.snapshotId);
    assert.equal(session.isProjectSourceFile(localFile), false);
    assert.equal(session.isProjectSourceFile(shared), true);
    await assert.rejects(session.collectScope([localFile]), /project source/i);
    assert.equal(await templateText(session), '<p>old</p>');
  } finally {
    await session.dispose();
  }
});
