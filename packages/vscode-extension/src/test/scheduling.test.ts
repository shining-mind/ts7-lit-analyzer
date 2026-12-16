import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {Uri} from 'vscode';
import {
  EditorAnalysisCoordinator,
  type CoordinatorSettings,
} from '../host/coordinator.js';
import {ProjectRuntime} from '../host/project-runtime.js';
import type {TrackedDocument} from '../host/documents.js';
import {candidate, project} from './server-project.js';

const settings: CoordinatorSettings = {
  trigger: 'onType',
  debounceMs: 400,
  maxWaitMs: 500,
  maxResidentProjects: 1,
  collectTiming: false,
};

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
          publications.push(documents.get(document.uri)!.text);
          return true;
        },
      },
    },
  });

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
  setup(() => mock.timers.enable({apis: ['setTimeout']}));
  teardown(() => mock.timers.reset());

  for (const late of [[], ['fourth'], ['fourth', 'fifth']]) {
    test(`maximum wait with a blocked queue and ${late.length} late edits`, async () => {
      const {coordinator, scheduler, starts, publications, edit} =
        await scheduling();

      const gate = Promise.withResolvers<void>();
      const held = scheduler.serialize(() => gate.promise);

      try {
        edit('first');
        mock.timers.tick(190);
        edit('second');
        mock.timers.tick(190);
        edit('third');
        mock.timers.tick(121);
        for (const text of late) {
          edit(text);
        }

        assert.deepEqual(starts, []);
        gate.resolve();
        await scheduler.settled();
        const expected = [late.at(-1) ?? 'third'];
        assert.deepEqual(starts, expected);
        mock.timers.tick(1000);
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
      mock.timers.tick(399);
      await scheduler.settled();
      assert.deepEqual(starts, []);
      mock.timers.tick(1);
      await gate.entered;
      edit('next');
      mock.timers.tick(300);
      edit('last');
      gate.release();
      await scheduler.settled();
      mock.timers.tick(199);
      await scheduler.settled();
      assert.deepEqual(starts, ['first']);
      assert.deepEqual(publications, []);

      mock.timers.tick(1);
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
        mock.timers.tick(400);
        await gate.entered;
        edit('latest');
        gate.release();
        await scheduler.settled();
        assert.equal(attempts, 2);
        assert.equal(coordinator.snapshot().runtimes[0].error, undefined);
        assert.deepEqual(starts, ['latest']);
        mock.timers.tick(1000);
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
      mock.timers.tick(400);
      await scheduler.settled();
      mock.timers.tick(1000);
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
            mock.timers.tick(400);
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

          mock.timers.tick(1000);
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
        mock.timers.tick(delay - 1);
        await scheduler.settled();
        assert.deepEqual(starts, []);
        mock.timers.tick(1);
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
        mock.timers.tick(50);
        coordinator.updateSettings(next);
        await expectAfter(350, 'original debounce');

        coordinator.updateSettings(settings);
        edit('first');
        mock.timers.tick(250);
        coordinator.updateSettings(next);
        edit('original maximum');
        await expectAfter(250, 'original maximum');

        coordinator.updateSettings(settings);
        edit('second');
        mock.timers.tick(50);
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
        mock.timers.tick(400);
        const before = coordinator.snapshot();
        coordinator.updateSettings(next);
        assert.deepEqual(coordinator.snapshot(), before);
        queue.release();
        await run.entered;
        coordinator.updateSettings(settings);
        run.release();
        await scheduler.settled();
        mock.timers.tick(1000);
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

      mock.timers.tick(1000);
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
      mock.timers.tick(250);
      edit('current');
      mock.timers.tick(100);
      assert.equal(
        await coordinator.feature(uri, 2, new AbortController().signal, read),
        undefined
      );
      assert.equal(
        await coordinator.feature(uri, 3, AbortSignal.abort(), read),
        undefined
      );
      mock.timers.tick(149);
      await scheduler.settled();
      assert.deepEqual(starts, []);
      mock.timers.tick(1);
      await scheduler.settled();
      assert.deepEqual(starts, ['current']);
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
          mock.timers.tick(400);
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
        mock.timers.tick(1000);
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
