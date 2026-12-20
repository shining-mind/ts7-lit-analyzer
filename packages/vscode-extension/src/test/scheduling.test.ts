import assert from 'node:assert/strict';
import {Uri} from 'vscode';
import {
  EditorAnalysisCoordinator,
  type CoordinatorSettings,
} from '../host/coordinator.js';
import {ProjectRuntime} from '../host/project-runtime.js';
import type {TrackedDocument} from '../host/documents.js';
import {candidate, project, view} from './server-project.js';

const settings: CoordinatorSettings = {
  trigger: 'onType',
  debounceMs: 400,
  maxWaitMs: 500,
  maxResidentProjects: 1,
  collectTiming: false,
};

// The Extension Host also owns timers. Replacing global setTimeout can
// let an unrelated cancellation consume a test timer with the same ID.
class TestClock {
  private now = 0;
  private readonly pending = new Set<{due: number; callback: () => void}>();

  arm(callback: () => void, delay: number) {
    const entry = {due: this.now + delay, callback};
    this.pending.add(entry);
    return () => {
      this.pending.delete(entry);
    };
  }

  tick(elapsed: number) {
    const end = this.now + elapsed;
    while (this.pending.size) {
      const next = [...this.pending].sort((a, b) => a.due - b.due)[0]!;
      if (next.due > end) {
        break;
      }
      this.now = next.due;
      this.pending.delete(next);
      next.callback();
    }
    this.now = end;
  }
}
let clock: TestClock;

function pause() {
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  return {
    entered: started.promise,
    release: gate.resolve,
    wait() {
      started.resolve();
      return gate.promise;
    },
  };
}

async function scheduling() {
  const uri = Uri.file('/app/app.ts');
  let document: TrackedDocument = {
    fileName: uri.fsPath,
    uri: uri.toString(true),
    version: 1,
    text: 'initial',
    lifetime: Symbol(),
    isDirty: false,
  };

  const association = {
    key: project.id,
    currentDirectory: project.currentDirectory,
    project,
    kind: 'configured' as const,
  };

  const router = {
    async associate() {
      return association;
    },
  };

  const starts: string[] = [];
  const publications: string[] = [];
  const coordinator = new EditorAnalysisCoordinator({
    settings,
    router,
    server: {
      current: () => true,
      disconnected: () => assert.fail('Unexpected disconnect'),
      connection: {
        disconnected: new AbortController().signal,
        async defaultProject() {
          return project;
        },
        async openProject() {
          starts.push(document.text);
          return candidate(new Map([[document.fileName, document.text]]));
        },
        async refreshProject(resident, files, _signal, options) {
          assert.equal(resident.current()?.project, project);
          assert.deepEqual(files, [document.fileName]);
          const text = options?.expected?.get(document.fileName);
          assert.equal(text, document.text);
          starts.push(text);
        },
        async dispose() {},
      },
      output: {
        clear() {},
        publish(_results, documents) {
          assert.equal(documents[0]?.uri, document.uri);
          publications.push(documents[0]!.text);
          return {status: 'accepted'};
        },
      },
    },
  });

  coordinator['scheduler']['arm'] = clock.arm.bind(clock);
  const tracker = coordinator['tracker'];
  tracker['open'].set(document.uri, document);
  coordinator['opened'](document);
  await coordinator.idle();
  assert.deepEqual(publications.splice(0), ['initial']);
  starts.length = 0;
  const scheduler = coordinator['scheduler'];

  function edit(text: string) {
    document = {
      ...document,
      version: document.version + 1,
      text,
      isDirty: true,
    };

    tracker['open'].set(document.uri, document);
    tracker['dirty'].set(document.uri, document);
    coordinator['changed'](document);
  }

  function save() {
    document = {...document, isDirty: false};
    tracker['open'].set(document.uri, document);
    tracker['dirty'].delete(document.uri);
    coordinator['saved'](document);
  }

  function close() {
    tracker['open'].delete(document.uri);
    tracker['dirty'].delete(document.uri);
    coordinator['closed'](document);
  }

  return {
    coordinator,
    scheduler,
    router,
    uri,
    starts,
    publications,
    edit,
    save,
    close,
  };
}

suite('Editor scheduling with a controlled clock', () => {
  setup(() => {
    clock = new TestClock();
  });

  test('two owners can run, a blocked sibling cannot consume a slot and failure releases it', async () => {
    const {coordinator, scheduler} = await scheduling();
    const [a, b, c] = ['a', 'b', 'c'].map(
      (key) =>
        new ProjectRuntime({
          key,
          kind: 'configured',
          currentDirectory: '/' + key,
        })
    );
    assert.ok(a && b && c);
    const left = pause();
    const right = pause();
    const events: string[] = [];
    const first = scheduler.serialize(left.wait, a);
    const sibling = scheduler.serialize(async () => {
      events.push('a2');
    }, a);
    const failed = assert.rejects(
      scheduler.serialize(async () => {
        await right.wait();
        throw new Error('test failure');
      }, b),
      /test failure/
    );
    const third = scheduler.serialize(async () => {
      events.push('c');
    }, c);
    try {
      await Promise.all([left.entered, right.entered]);
      assert.deepEqual(events, []);
      right.release();
      await failed;
      await third;
      assert.deepEqual(events, ['c']);
      left.release();
      await Promise.all([first, sibling]);
      assert.deepEqual(events, ['c', 'a2']);
    } finally {
      left.release();
      right.release();
      await coordinator.dispose();
    }
  });

  test('a deferred association without a session cannot block two resident owners', async () => {
    const {coordinator, scheduler} = await scheduling();
    coordinator.updateSettings({
      ...settings,
      trigger: 'onSave',
      maxResidentProjects: 2,
    });
    await coordinator.idle();
    const registry = coordinator['registry'];
    const a = registry.runtimes.get(project.id)!;
    const b = new ProjectRuntime({
      key: 'b',
      kind: 'configured',
      currentDirectory: '/b',
    });
    b.serverProject = candidate();
    registry.runtimes.set('b', b);
    const gate = pause();
    try {
      const held = scheduler.serialize(gate.wait, a);
      await gate.entered;
      const c = new ProjectRuntime({
        key: 'c',
        kind: 'configured',
        currentDirectory: '/c',
      });
      registry.runtimes.set('c', c);
      scheduler.schedule(c, true);
      const obsolete = scheduler.serialize(async () => c.serverProject, c);
      const ready = scheduler.serialize(async () => b.serverProject, b);
      await Promise.resolve();
      c.deferred = true;
      scheduler.cancel(c);
      assert.equal(await obsolete, undefined);
      assert.equal(await ready, b.serverProject);
      assert.equal(registry.needsEviction(b), false);
      assert.equal(registry.needsEviction(c), true);
      assert.equal(
        await scheduler.serialize(async () => b.serverProject, b),
        b.serverProject
      );
      gate.release();
      await held;
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('closing the evictee drains reads and disposal before an already queued admission', async () => {
    const {coordinator, scheduler, close} = await scheduling();
    const registry = coordinator['registry'];
    const previous = registry.runtimes.get(project.id)!;
    const next = new ProjectRuntime({
      key: 'next',
      kind: 'configured',
      currentDirectory: '/next',
    });
    const read = pause();
    const disposal = pause();
    let disposing = false;
    previous.serverProject!.dispose = async () => {
      disposing = true;
      await disposal.wait();
    };
    let admitted = false;
    try {
      const held = scheduler.serialize(read.wait, previous);
      await read.entered;
      next.openFiles.add(Uri.file('/next/index.ts').toString(true));
      registry.runtimes.set('next', next);
      registry.activate(next);
      const before = registry.makeResident.bind(registry);
      registry.makeResident = async (runtime) => {
        if (runtime === next) {
          admitted = true;
          scheduler.cancel(runtime);
        }
        await before(runtime);
      };
      scheduler.schedule(next, true);
      await Promise.resolve();
      close();
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.ok(!disposing && !admitted);
      read.release();
      await held;
      await disposal.entered;
      assert.equal(admitted, false);
      disposal.release();
      await scheduler.settled();
      assert.equal(admitted, true);
    } finally {
      read.release();
      disposal.release();
      await coordinator.dispose();
    }
  });

  test('same-key reopen waits for old work and disposal at capacity one', async () => {
    const {coordinator, scheduler, starts, publications, close, uri} =
      await scheduling();
    const previous = coordinator['runtimes'].get(project.id)!;
    const doc = coordinator['tracker'].get(uri)!;
    const old = previous.serverProject!;
    const read = pause();
    const disposal = pause();
    let disposing = false;
    old.dispose = async () => {
      disposing = true;
      await disposal.wait();
    };
    try {
      const held = scheduler.serialize(read.wait, previous);
      await read.entered;
      close();
      const next = {...doc, lifetime: Symbol()};
      coordinator['tracker']['open'].set(doc.uri, next);
      coordinator['opened'](next);
      await coordinator['registry'].settled();
      assert.notEqual(coordinator['runtimes'].get(project.id), previous);
      assert.equal(disposing, false);
      assert.deepEqual(starts, []);
      read.release();
      await held;
      await disposal.entered;
      assert.deepEqual(starts, []);
      disposal.release();
      await coordinator.idle();
      assert.deepEqual(starts, ['initial']);
      assert.deepEqual(publications, ['initial']);
    } finally {
      read.release();
      disposal.release();
      await coordinator.dispose();
    }
  });

  for (const late of [[], ['fourth'], ['fourth', 'fifth']]) {
    test(`maximum wait with a blocked queue and ${late.length} late edits`, async () => {
      const {coordinator, scheduler, starts, publications, edit} =
        await scheduling();

      const gate = Promise.withResolvers<void>();
      const held = scheduler.serialize(() => gate.promise);

      try {
        edit('first');
        clock.tick(190);
        edit('second');
        clock.tick(190);
        edit('third');
        clock.tick(121);
        for (const text of late) {
          edit(text);
        }

        assert.deepEqual(starts, []);
        gate.resolve();
        await scheduler.settled();
        const expected = [late.at(-1) ?? 'third'];
        assert.deepEqual(starts, expected);
        clock.tick(1000);
        await scheduler.settled();
        assert.deepEqual(starts, expected);
        assert.deepEqual(publications, expected);
      } finally {
        gate.resolve();
        await held;
        await coordinator.dispose();
      }
    });
  }

  test('a captured run leaves a fresh deadline for the next burst', async () => {
    const {coordinator, scheduler, starts, publications, edit} =
      await scheduling();

    const gate = pause();
    const connection = coordinator['host']!.connection;
    const refresh = connection.refreshProject;

    connection.refreshProject = async (...args) => {
      await refresh(...args);
      await gate.wait();
    };

    try {
      edit('first');
      clock.tick(399);
      await scheduler.settled();
      assert.deepEqual(starts, []);
      clock.tick(1);
      await gate.entered;
      edit('next');
      clock.tick(300);
      edit('last');
      gate.release();
      await scheduler.settled();
      clock.tick(199);
      await scheduler.settled();
      assert.deepEqual(starts, ['first']);
      assert.deepEqual(publications, []);

      clock.tick(1);
      await scheduler.settled();
      assert.deepEqual(starts, ['first', 'last']);
      assert.deepEqual(publications, ['last']);
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  for (const stage of ['residency', 'lookup', 'failed lookup']) {
    test(`retries a superseded ${stage} before running`, async () => {
      const {coordinator, scheduler, router, starts, publications, edit} =
        await scheduling();

      const gate = pause();
      const registry = coordinator['registry'];
      let attempts = 0;
      if (stage === 'residency') {
        const makeResident = registry.makeResident.bind(registry);
        registry.makeResident = async (runtime) => {
          if (++attempts === 1) {
            await gate.wait();
          }

          await makeResident(runtime);
        };
      } else {
        const associate = router.associate;
        router.associate = async () => {
          const selected = await associate();
          if (++attempts === 1) {
            await gate.wait();

            if (stage === 'failed lookup') {
              throw new Error('obsolete');
            }

            return {...selected, key: 'obsolete'};
          }

          return selected;
        };
      }

      try {
        edit('obsolete');
        clock.tick(400);
        await gate.entered;
        edit('latest');
        gate.release();
        await scheduler.settled();
        assert.equal(attempts, 2);
        assert.equal(coordinator.snapshot().runtimes[0].error, undefined);
        assert.deepEqual(starts, ['latest']);
        clock.tick(1000);
        await scheduler.settled();
        assert.deepEqual(publications, ['latest']);
      } finally {
        gate.release();
        await coordinator.dispose();
      }
    });
  }

  test('a current routing failure ends the attempt', async () => {
    const {coordinator, scheduler, router, starts, edit} = await scheduling();
    let attempts = 0;
    router.associate = async () => {
      attempts++;
      throw new Error('no project');
    };

    try {
      edit('current');
      clock.tick(400);
      await scheduler.settled();
      clock.tick(1000);
      await scheduler.settled();
      assert.equal(attempts, 1);
      assert.deepEqual(starts, []);
      const [runtime] = coordinator.snapshot().runtimes;
      assert.equal(runtime.pending, false);
      assert.equal(runtime.stale, true);
      assert.match(runtime.error!, /no project/);
    } finally {
      await coordinator.dispose();
    }
  });

  for (const state of ['waiting', 'due']) {
    for (const action of ['save', 'close', 'onSave', 'evict', 'dispose']) {
      test(`${action} retires ${state} typing`, async () => {
        const {
          coordinator,
          scheduler,
          starts,
          publications,
          edit,
          save,
          close,
          uri,
        } = await scheduling();

        const gate = pause();
        const held = scheduler.serialize(gate.wait);
        const registry = coordinator['registry'];
        const runtime = registry.runtimes.get(project.id)!;
        let disposing: Promise<void> | undefined;
        try {
          edit('pending');
          if (state === 'due') {
            clock.tick(400);
          }

          if (action === 'save') {
            save();
          } else if (action === 'close') {
            close();
          } else if (action === 'onSave') {
            coordinator.updateSettings({...settings, trigger: 'onSave'});
          } else if (action === 'dispose') {
            disposing = coordinator.dispose();
          } else {
            const other = new ProjectRuntime({
              key: 'other',
              kind: 'configured',
              currentDirectory: '/other',
            });

            registry.runtimes.set(other.association.key, other);
            registry.activate(other);
            await registry.makeResident(other);
            assert.equal(runtime.resident, false);
            registry.activate(runtime);
            edit('reactivated');
          }

          gate.release();
          await held;
          await disposing;
          await scheduler.settled();
          if (action === 'save') {
            assert.deepEqual(starts, ['pending']);
            assert.equal(
              runtime.acceptedRun!.versions.get(uri.toString(true))!.isDirty,
              false
            );
          } else {
            assert.deepEqual(starts, []);
          }

          clock.tick(1000);
          await scheduler.settled();
          if (action === 'onSave') {
            assert.equal(
              await coordinator.feature(
                uri,
                2,
                new AbortController().signal,
                async () => 'stale'
              ),
              undefined
            );
            assert.deepEqual(starts, []);
            save();
            await coordinator.idle();
          }

          const expected =
            action === 'evict'
              ? ['reactivated']
              : action === 'save' || action === 'onSave'
                ? ['pending']
                : [];
          assert.deepEqual(starts, expected);
          assert.deepEqual(publications, expected);
        } finally {
          gate.release();
          await coordinator.dispose();
        }
      });
    }
  }

  for (const intervals of [
    {debounceMs: 300},
    {maxWaitMs: 200},
    {debounceMs: 300, maxWaitMs: 200},
  ]) {
    const next = {...settings, ...intervals};
    const label = Object.keys(intervals).join(' and ');

    test(`changing ${label} preserves current views and armed deadlines`, async () => {
      const {coordinator, scheduler, starts, publications, edit} =
        await scheduling();

      async function expectAfter(delay: number, text: string) {
        clock.tick(delay - 1);
        await scheduler.settled();
        assert.deepEqual(starts, []);
        clock.tick(1);
        await scheduler.settled();
        assert.deepEqual(starts.splice(0), [text]);
        assert.deepEqual(publications.splice(0), [text]);
      }

      try {
        const accepted = coordinator.snapshot();
        coordinator.updateSettings(next);
        await scheduler.settled();
        assert.deepEqual(coordinator.snapshot(), accepted);

        coordinator.updateSettings(settings);
        edit('original debounce');
        clock.tick(50);
        coordinator.updateSettings(next);
        await expectAfter(350, 'original debounce');

        coordinator.updateSettings(settings);
        edit('first');
        clock.tick(250);
        coordinator.updateSettings(next);
        edit('original maximum');
        await expectAfter(250, 'original maximum');

        coordinator.updateSettings(settings);
        edit('second');
        clock.tick(50);
        coordinator.updateSettings(next);
        edit('new debounce');
        await expectAfter(next.debounceMs, 'new debounce');

        edit('new burst');
        await expectAfter(
          Math.min(next.debounceMs, next.maxWaitMs),
          'new burst'
        );
      } finally {
        await coordinator.dispose();
      }
    });

    test(`changing ${label} while due or executing preserves one publication`, async () => {
      const {coordinator, scheduler, starts, publications, edit} =
        await scheduling();

      const queue = pause();
      const run = pause();
      const connection = coordinator['host']!.connection;
      const refresh = connection.refreshProject;
      connection.refreshProject = async (...args) => {
        await run.wait();
        return refresh(...args);
      };

      try {
        void scheduler.serialize(queue.wait);
        edit('current');
        clock.tick(400);
        const before = coordinator.snapshot();
        coordinator.updateSettings(next);
        assert.deepEqual(coordinator.snapshot(), before);
        queue.release();
        await run.entered;
        coordinator.updateSettings(settings);
        run.release();
        await scheduler.settled();
        clock.tick(1000);
        await scheduler.settled();
        assert.deepEqual(starts, ['current']);
        assert.deepEqual(publications, ['current']);
        assert.deepEqual(coordinator.snapshot(), {
          ...before,
          runtimes: [
            {
              ...before.runtimes[0],
              pending: false,
              stale: false,
              acceptedRevision: before.runtimes[0].revision,
            },
          ],
          executing: false,
        });
      } finally {
        queue.release();
        run.release();
        await coordinator.dispose();
      }
    });
  }

  test('mixed changes still apply trigger, timing and residency policy', async () => {
    const {coordinator, starts, edit} = await scheduling();
    const registry = coordinator['registry'];
    const runtime = registry.runtimes.get(project.id)!;
    try {
      edit('dirty');
      coordinator.updateSettings({
        ...settings,
        debounceMs: 1,
        trigger: 'onSave',
      });

      clock.tick(1000);
      await coordinator.idle();
      assert.deepEqual(starts, []);

      coordinator.updateSettings({
        ...settings,
        debounceMs: 2,
        collectTiming: true,
        maxResidentProjects: 2,
      });

      await coordinator.idle();
      assert.deepEqual(starts, ['dirty']);
      assert.equal(typeof runtime.acceptedRun?.startedAt, 'number');

      registry.activate(runtime);
      const other = new ProjectRuntime({
        key: 'other',
        kind: 'configured',
        currentDirectory: '/other',
      });

      other.serverProject = candidate();
      registry.runtimes.set(other.association.key, other);
      await registry.makeResident(runtime);
      assert.equal(other.resident, true);
      coordinator.updateSettings({...settings, maxWaitMs: 20});
      await coordinator.idle();
      assert.equal(other.resident, false);
      assert.equal(runtime.acceptedRun?.startedAt, undefined);
    } finally {
      await coordinator.dispose();
    }
  });

  test('stale and pre-cancelled requests leave the original deadline intact', async () => {
    const {coordinator, scheduler, starts, uri, edit} = await scheduling();
    const read = async () => assert.fail('Unexpected provider read');

    try {
      edit('first');
      clock.tick(250);
      edit('current');
      clock.tick(100);
      assert.equal(
        await coordinator.feature(uri, 2, new AbortController().signal, read),
        undefined
      );
      assert.equal(
        await coordinator.feature(uri, 3, AbortSignal.abort(), read),
        undefined
      );
      clock.tick(149);
      await scheduler.settled();
      assert.deepEqual(starts, []);
      clock.tick(1);
      await scheduler.settled();
      assert.deepEqual(starts, ['current']);
    } finally {
      await coordinator.dispose();
    }
  });

  test('cancellation after enrichment reconciles the committed generation once', async () => {
    const {coordinator, uri, starts, publications, scheduler} =
      await scheduling();
    const runtime = coordinator['registry'].runtimes.get(project.id)!;
    const token = new AbortController();
    const next = view(2);
    try {
      const answer = await coordinator.feature(
        uri,
        1,
        token.signal,
        async (resident) => {
          const analyze = resident.templates.analyzeFile;
          resident.current = () => next;
          resident.templates.analyzeFile = async (file) => ({
            ...(await analyze(file)),
            generation: 2,
          });
          token.abort();
          return 'obsolete';
        }
      );
      assert.equal(answer, undefined);
      await scheduler.settled();
      clock.tick(1000);
      await scheduler.settled();
      assert.equal(runtime.view, next);
      assert.deepEqual(starts, ['initial']);
      assert.deepEqual(publications, ['initial']);
      assert.equal(
        await coordinator.feature(
          uri,
          1,
          new AbortController().signal,
          async () => 'live'
        ),
        'live'
      );
    } finally {
      await coordinator.dispose();
    }
  });

  for (const due of [false, true]) {
    test(`cancellation preserves shared analysis when already due = ${due}`, async () => {
      const {coordinator, scheduler, starts, publications, uri, edit} =
        await scheduling();

      const gate = pause();
      const token = new AbortController();
      const held = scheduler.serialize(gate.wait);
      const read = async () => 'current';

      try {
        edit('current');
        if (due) {
          clock.tick(400);
        }

        const runtime = coordinator['registry'].runtimes.get(project.id)!;
        const request = runtime.pending;
        assert.equal(request?.due, due);
        const cancelled = coordinator.feature(uri, 2, token.signal, read);
        token.abort();
        assert.equal(await cancelled, undefined);
        assert.equal(runtime.pending, request);
        assert.equal(runtime.pending?.due, true);
        const live = coordinator.feature(
          uri,
          2,
          new AbortController().signal,
          read
        );
        assert.deepEqual(starts, []);
        gate.release();
        assert.equal(await live, 'current');
        clock.tick(1000);
        await scheduler.settled();
        assert.deepEqual(starts, ['current']);
        assert.deepEqual(publications, ['current']);
      } finally {
        gate.release();
        await held;
        await coordinator.dispose();
      }
    });
  }
});

suite('Selective editor invalidation', () => {
  setup(() => {
    clock = new TestClock();
  });

  const shared = '/shared/registration.ts';
  const other = '/independent/b.ts';
  const inputs = {
    configFileName: '/app/tsconfig.json',
    sources: ['/app/app.ts', shared, '/ambient/global.d.ts'],
    roots: ['/app/app.ts', shared],
    references: ['/lib'],
    extendedConfigs: ['/config/base.json'],
  };

  async function isolated() {
    const controls = await scheduling();
    const {coordinator} = controls;
    const runtime = coordinator['registry'].runtimes.get(project.id)!;
    runtime.serverProject!.inputs = () => inputs;
    function change(fileName: string) {
      const tracker = coordinator['tracker'];
      const uri = Uri.file(fileName).toString(true);
      const previous = tracker['open'].get(uri);
      const doc = {
        fileName,
        uri,
        text: 'changed',
        version: (previous?.version ?? 0) + 1,
        lifetime: previous?.lifetime ?? Symbol(),
        isDirty: true,
      };
      tracker['open'].set(uri, doc);
      tracker['dirty'].set(uri, doc);
      coordinator['changed'](doc);
      return doc;
    }
    return {...controls, runtime, change};
  }

  test('an excluded edit preserves the deadline, an admitted run and its feature guard', async () => {
    const {coordinator, runtime, edit, starts, publications, scheduler, uri} =
      await isolated();
    const tracker = coordinator['tracker'];
    const otherDoc = {
      uri: Uri.file(other).toString(true),
      fileName: other,
      text: 'other',
      isDirty: true,
      version: 1,
      lifetime: Symbol(),
    };
    const key = 'independent';
    const separate = new ProjectRuntime({
      key,
      kind: 'configured',
      currentDirectory: '/independent',
    });
    separate.resident = false;
    coordinator['registry'].runtimes.set(key, separate);
    coordinator['registry'].associations.set(otherDoc.uri, key);
    function change() {
      const doc = {...otherDoc, version: ++otherDoc.version};
      tracker['open'].set(doc.uri, doc);
      coordinator['changed'](doc);
    }
    const gate = pause();
    try {
      edit('due');
      clock.tick(250);
      const pending = runtime.pending;
      change();
      assert.equal(runtime.pending, pending);
      const check = runtime.serverProject!.templates.analyzeFile;
      runtime.serverProject!.templates.analyzeFile = async (...args) => {
        await gate.wait();
        return check(...args);
      };
      clock.tick(150);
      await gate.entered;
      const run = runtime.controller!;
      change();
      assert.ok(!run.signal.aborted);
      gate.release();
      await scheduler.settled();
      assert.deepEqual(starts, ['due']);
      assert.deepEqual(publications, ['due']);
      const valid = coordinator.featureGuard(uri);
      change();
      assert.ok(valid());
      edit('newer');
      assert.ok(!valid());
      assert.equal(separate.resident, false);
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('onSave defers possible contributors and a disk event cannot promote them', async () => {
    const {coordinator, runtime, change, starts, uri} = await isolated();
    try {
      coordinator.updateSettings({...settings, trigger: 'onSave'});
      await coordinator.idle();
      starts.length = 0;
      const current = runtime.acceptedRun;
      change(other);
      assert.equal(runtime.acceptedRun, current);
      assert.equal(
        await coordinator.feature(
          uri,
          1,
          new AbortController().signal,
          async () => 42
        ),
        42
      );
      change(shared);
      change('/ambient/global.d.ts');
      coordinator['external']('/lib/counter.ts', false);
      assert.ok(runtime.stale && runtime.deferred);
      clock.tick(1000);
      await coordinator.idle();
      assert.equal(
        await coordinator.feature(
          uri,
          1,
          new AbortController().signal,
          async () => 42
        ),
        undefined
      );
      assert.deepEqual(starts, []);
      coordinator['saved'](coordinator['tracker'].get(uri)!);
      await coordinator.idle();
      assert.deepEqual(starts, ['initial']);
      assert.ok(!runtime.deferred);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a creation known to another resident revalidates the old exclusion', async () => {
    const {coordinator, runtime, uri} = await isolated();
    const file = '/app/new-registration.ts';
    const second = new ProjectRuntime({
      key: 'second',
      kind: 'configured',
      currentDirectory: '/independent',
    });
    second.openFiles.add(Uri.file(other).toString(true));
    second.serverProject = candidate();
    second.serverProject.inputs = () => ({
      configFileName: '/independent/tsconfig.json',
      roots: [other, file],
      sources: [other, file],
      references: [],
      extendedConfigs: [],
    });
    coordinator['registry'].runtimes.set(second.association.key, second);

    try {
      const current = coordinator.featureGuard(uri);
      coordinator['external'](file, false);
      assert.ok(current());
      assert.equal(runtime.pending, undefined);
      assert.ok(second.pending);

      coordinator['external'](file, true);
      assert.ok(runtime.stale);
      assert.ok(!current());
      assert.ok(runtime.structuralChange);
      assert.ok(runtime.restoreFiles.has(file));
      assert.ok(runtime.pending);
    } finally {
      await coordinator.dispose();
    }
  });

  test('coalesces repeated disk notifications and drops callbacks on eviction', async () => {
    const {coordinator, runtime, starts} = await isolated();
    try {
      coordinator['external'](other, false);
      assert.equal(runtime.pending, undefined);
      coordinator['external'](shared, false);
      const request = runtime.pending;
      assert.ok(request);
      coordinator['external'](shared, true);
      assert.equal(runtime.pending, request);
      assert.ok(runtime.stale);
      clock.tick(74);
      assert.deepEqual(starts, []);
      clock.tick(1);
      await coordinator.idle();
      assert.deepEqual(starts, ['initial']);
      let releases = 0;
      runtime.watches = {
        dispose() {
          releases++;
        },
      };
      coordinator['external']('/config/base.json', false);
      assert.ok(runtime.structuralChange);
      runtime.resident = false;
      coordinator['scheduler'].cancel(runtime);
      await runtime.release();
      coordinator['external'](shared, true);
      clock.tick(500);
      await coordinator.idle();
      assert.equal(releases, 1);
      assert.deepEqual(starts, ['initial']);
      assert.equal(runtime.restoreFiles.size, 0);
      assert.ok(runtime.reactivating);
    } finally {
      await coordinator.dispose();
    }
  });
});
