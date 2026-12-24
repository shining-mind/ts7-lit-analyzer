import {beforeEach, suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {Uri} from 'vscode';
import {ServerSynchronizationError} from '@ts7-lit-analyzer/analyzer-core/server';
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  rename,
  realpath,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  EditorAnalysisCoordinator,
  type CoordinatorSettings,
  type CoordinatorLogger,
} from '../host/coordinator.js';
import {ProjectRuntime} from '../host/project-runtime.js';
import {observedPaths} from '../host/project-inputs.js';
import {ProjectWatches} from '../host/project-watches.js';
import type {
  AnalyzerWork,
  ServerProjectInputs,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {TrackedDocument} from '../host/documents.js';
import {
  candidate,
  project,
  view,
  unexpectedStylesheets,
} from './server-project.js';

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

async function scheduling(
  options = settings,
  initial = 'initial',
  logger?: CoordinatorLogger
) {
  const uri = Uri.file('/app/app.ts');
  let document: TrackedDocument = {
    fileName: uri.fsPath,
    uri: uri.toString(true),
    version: 1,
    text: initial,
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
    settings: options,
    ...(logger && {logger}),
    router,
    server: {
      current: () => true,
      disconnected: () => assert.fail('Unexpected disconnect'),
      connection: {
        ...unexpectedStylesheets,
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
  assert.deepEqual(publications.splice(0), [initial]);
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

function subscription(inputs: ServerProjectInputs) {
  return {inputs, paths: observedPaths(inputs), dispose() {}};
}

async function observedTabs(
  options = settings,
  initial = 'initial',
  logger?: CoordinatorLogger
) {
  const controls = await scheduling(options, initial, logger);
  const {coordinator, uri, starts} = controls;
  const tracker = coordinator['tracker'];
  const host = coordinator['host']!;
  const runtime = coordinator['registry'].runtimes.get(project.id)!;
  const session = runtime.serverProject!;
  const a = tracker.get(uri)!;
  const sibling = Uri.file('/app/b.ts');
  const b = {
    ...a,
    fileName: sibling.fsPath,
    uri: sibling.toString(true),
    lifetime: Symbol(),
  };
  tracker['open'].set(b.uri, b);
  coordinator['associations'].set(b.uri, project.id);
  runtime.openFiles.add(b.uri);
  const problems = new Set<string>();
  for (const doc of [a, b]) {
    const problem = {
      fileName: doc.fileName,
      severity: 'error' as const,
      source: 'test',
      message: 'original',
      range: {start: 0, end: 1},
    };
    runtime.published.set(doc.fileName, {
      fileName: doc.fileName,
      sourceLength: doc.text.length,
      diagnostics: [problem],
      issues: [],
      segments: [],
      templates: [],
    });
    problems.add(doc.uri);
  }
  runtime.acceptedRun = {
    ...runtime.acceptedRun!,
    versions: new Map([
      [a.uri, a],
      [b.uri, b],
    ]),
  };
  const sources = [a.fileName, b.fileName];
  const baseline = {
    sources,
    roots: sources,
    extendedConfigs: [],
    references: [],
  };
  const observed: string[][] = [];
  const checked: string[][] = [];
  const displayed: string[][] = [];
  session.inputs = () => baseline;
  runtime.watches = subscription(baseline);
  host.output.current = () => true;
  host.output.clear = (uris) => {
    for (const key of uris) problems.delete(key);
  };
  host.output.publish = (_results, docs, _retained, restore) => {
    displayed.push(docs.map((doc) => doc.fileName));
    for (const doc of docs) problems.add(doc.uri);
    if (restore)
      for (const [key, diagnostics] of restore)
        if (diagnostics.length) problems.add(key);
    return {status: 'accepted'};
  };
  host.connection.refreshProject = async (
    resident,
    _files,
    _signal,
    options
  ) => {
    const edit = options?.documentEdit;
    assert.ok(edit);
    assert.equal(edit.baseSnapshotId, resident.current()?.snapshotId);
    starts.push(edit.previousText);
    const changed = [edit, ...(edit.others ?? [])].filter(
      ({fileName, previousText}) =>
        options.expected?.get(fileName) !== previousText
    );
    const files = changed.map((doc) => doc.fileName);
    observed.push(files);
    const shared = files.some((file) => options.expected?.get(file) === 'API');
    const next = {...view(), snapshotId: 's' + starts.length};
    resident.current = () => next;
    resident.inputs = () => ({
      ...baseline,
      observedTransition: {
        baseSnapshotId: edit.baseSnapshotId,
        files,
        stableInputs: true,
        generation: next.generation,
        impact: shared ? 'shared' : files.length ? 'local' : 'unchanged',
      },
    });
  };
  session.templates.analyzeFiles = async (files) => {
    checked.push([...files]);
    const current = session.current()!;
    return Promise.all(
      files.map(async (file) => ({
        ...(await session.templates.analyzeFile(file)),
        snapshotId: current.snapshotId,
        diagnostics: [
          {
            fileName: file,
            source: 'test',
            message: 'updated',
            severity: 'error' as const,
            range: {start: 0, end: 1},
          },
        ],
      }))
    );
  };
  function editB(text: string) {
    const previous = tracker.get(sibling)!;
    const doc = {
      ...previous,
      text,
      version: previous.version + 1,
      isDirty: true,
    };
    tracker['open'].set(b.uri, doc);
    tracker['dirty'].set(b.uri, doc);
    coordinator['changed'](doc);
  }
  return {
    ...controls,
    host,
    session,
    runtime,
    tracker,
    observed,
    checked,
    displayed,
    problems,
    a,
    b,
    sibling,
    editB,
  };
}

suite('Editor scheduling with a controlled clock', () => {
  beforeEach(() => {
    clock = new TestClock();
  });

  test('a late association cannot take priority from the latest active editor', async () => {
    const {coordinator, router, uri, starts} = await scheduling({
      ...settings,
      maxResidentProjects: 1,
    });
    const registry = coordinator['registry'];
    const tracker = coordinator['tracker'];
    const active = tracker.get(uri)!;
    registry.runtimeFor(active)!.serverProject!.inputs = () => ({
      configFileName: '/app/tsconfig.json',
      sources: [active.fileName],
      roots: [active.fileName],
      extendedConfigs: [],
      references: [],
    });
    const pending = Uri.file('/other/doc.ts');
    const previous = {
      ...active,
      fileName: pending.fsPath,
      uri: pending.toString(true),
      lifetime: Symbol(),
    };
    tracker['open'].set(previous.uri, previous);
    const gate = pause();
    const other = {id: 'other', currentDirectory: '/other'};
    router.associate = async () => {
      await gate.wait();
      return {
        key: other.id,
        kind: 'configured',
        project: other,
        currentDirectory: other.currentDirectory,
      };
    };
    try {
      const first = coordinator['activate'](previous);
      await gate.entered;
      await coordinator['activate'](active);
      gate.release();
      await first;
      assert.equal(registry.activeProjectKey, project.id);
      assert.ok(coordinator.featureGuard(uri)());
      assert.equal(registry.runtimeFor(previous)?.pending, undefined);
      assert.deepEqual(starts, []);
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('names in the first edited consumer arrive before a coalesced API update finishes', async () => {
    const {coordinator, uri, session, edit, editB, runtime, a, b} =
      await observedTabs();
    const gate = pause();
    const requests: string[] = [];
    const analyze = session.templates.analyzeFiles.bind(session.templates);
    session.templates.analyzeFiles = async (files, options, subscribe) => {
      assert.deepEqual(files, [a.fileName, b.fileName]);
      const stop = subscribe?.((request) => {
        requests.push(request.fileName);
        if (request.fileName === a.fileName) request.deliver([]);
      });
      try {
        await gate.wait();
        return await analyze(files, options);
      } finally {
        stop?.();
      }
    };
    try {
      edit('html`<x-input co>`');
      editB('API');
      const reply = coordinator.completion(
        uri,
        2,
        14,
        new AbortController().signal
      );
      await gate.entered;
      assert.deepEqual(requests, [a.fileName]);
      const names = await reply;
      assert.ok(names && names.valid());
      assert.equal(runtime.acceptedRun, undefined);
      gate.release();
      await coordinator.idle();
      assert.ok(names.valid());
      assert.equal(runtime.acceptedRevision, runtime.revision);
      edit('another edit');
      assert.ok(!names.valid());
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('typing in the first template can start automatic names before publication', async () => {
    const {coordinator, edit, uri} = await observedTabs(settings, 'export {};');
    try {
      const text = 'html`<x-popover\n   trig></x-popover>`;';
      edit(text);
      assert.ok(coordinator.canStartBinding(uri, text.indexOf('trig')));
      const after = text + ' function f() { const another = 0; }';
      edit(after);
      assert.equal(
        coordinator.canStartBinding(uri, after.indexOf('another')),
        false
      );
      const outside =
        'const label = `name`; function f() { const another = 0; }';
      edit(outside);
      assert.equal(
        coordinator.canStartBinding(uri, outside.indexOf('another')),
        false
      );
    } finally {
      await coordinator.dispose();
    }
  });

  test('activating a dirty evicted project retains its demand until save', async () => {
    const {coordinator, edit, uri, save, starts} = await scheduling({
      ...settings,
      trigger: 'onSave',
    });
    const registry = coordinator['registry'];
    const runtime = registry.runtimes.get(project.id)!;
    const second = new ProjectRuntime({
      key: 'other',
      currentDirectory: '/other',
      kind: 'configured',
    });
    second.serverProject = candidate();
    try {
      registry.runtimes.set('other', second);
      registry.activate(second);
      await registry.makeResident(second);
      assert.ok(!runtime.resident && !runtime.serverProject);
      edit('while evicted');
      await coordinator['activate'](coordinator['tracker'].get(uri)!);
      await coordinator.idle();
      assert.deepEqual(starts, []);
      assert.ok(second.serverProject);
      save();
      await coordinator.idle();
      assert.deepEqual(starts, ['while evicted']);
      assert.ok(runtime.resident && runtime.serverProject);
      assert.ok(!second.resident && !second.serverProject);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a previously unknown tag may become Lit after a change to its re-export', async () => {
    const source = "import {tag} from './b.js'; tag`<test-box foo>`;";
    const {coordinator, uri, editB, runtime} = await observedTabs(
      settings,
      source
    );
    try {
      const offset = source.indexOf('foo');
      assert.ok(!coordinator.mayContainTemplate(uri, offset));
      editB("export {html as tag} from 'lit';");
      assert.ok(runtime.stale);
      assert.ok(coordinator.mayContainTemplate(uri, offset));
      assert.ok(coordinator.canStartBinding(uri, offset));
    } finally {
      await coordinator.dispose();
    }
  });

  test('only an intact closing delimiter rules out ordinary code after a template', async () => {
    const source = 'html`<x-box>`; function f() { return this. }';
    const {coordinator, uri, runtime, edit, a} = await observedTabs(
      settings,
      source
    );
    try {
      const end = source.indexOf(';');
      runtime.published.get(a.fileName)!.templates = [{start: 0, end}];
      assert.ok(coordinator.mayContainTemplate(uri, source.indexOf('x-box')));
      assert.ok(
        !coordinator.mayContainTemplate(uri, source.indexOf('this.') + 5)
      );
      edit(source.replace('this.', 'other.'));
      assert.ok(
        !coordinator.mayContainTemplate(uri, source.indexOf('this.') + 6)
      );
      const outer = 'html`<div> ${' + source.slice(0, end) + '} <x-other>';
      edit(outer);
      assert.ok(coordinator.mayContainTemplate(uri, outer.length));
      const added = source + ' html`<x-card ';
      edit(added);
      assert.ok(coordinator.mayContainTemplate(uri, added.length));
    } finally {
      await coordinator.dispose();
    }
  });

  test('a verified project mismatch rechecks routing once and drops the stale request', async () => {
    const {coordinator, host, edit, runtime, router, checked, a, b} =
      await observedTabs();
    try {
      const route = router.associate;
      let lookups = 0;
      router.associate = async () => {
        lookups++;
        return route();
      };
      const requests: string[][] = [];
      host.connection.refreshProject = async (
        _resident,
        files,
        _signal,
        options
      ) => {
        requests.push([...files]);
        if (requests.length === 1) {
          assert.ok(options?.documentEdit);
          throw new ServerSynchronizationError(undefined, 'association');
        }
        assert.equal(options?.documentEdit, undefined);
      };
      edit('changed');
      clock.tick(500);
      await coordinator.idle();
      assert.equal(lookups, 2);
      assert.deepEqual(requests, [
        [a.fileName, b.fileName],
        [a.fileName, b.fileName],
      ]);
      assert.deepEqual(checked, [[a.fileName, b.fileName]]);
      assert.equal(runtime.stale, false);
    } finally {
      await coordinator.dispose();
    }
  });
  test('save and undo preserve Problems without repeating accepted rules', async () => {
    const {
      coordinator,
      save,
      edit,
      checked,
      observed,
      problems,
      a,
      b,
      runtime,
    } = await observedTabs();
    try {
      const assertCurrent = () => {
        assert.deepEqual(problems, new Set([a.uri, b.uri]));
        assert.equal(runtime.stale, false);
        assert.equal(runtime.acceptedRevision, runtime.revision);
      };
      save();
      await coordinator.idle();
      assertCurrent();
      edit('typing');
      edit(a.text);
      clock.tick(500);
      await coordinator.idle();
      assertCurrent();
      assert.deepEqual(checked, []);
      assert.deepEqual(observed, [[], []]);
      edit('current');
      clock.tick(500);
      await coordinator.idle();
      save();
      await coordinator.idle();
      assertCurrent();
      assert.deepEqual(checked, [[a.fileName]]);
      assert.deepEqual(observed, [[], [], [a.fileName], []]);
    } finally {
      await coordinator.dispose();
    }
  });

  test('saving unchanged B releases deferred edits in A and coalesces both files', async () => {
    const {
      coordinator,
      tracker,
      runtime,
      edit,
      editB,
      checked,
      observed,
      a,
      b,
    } = await observedTabs({...settings, trigger: 'onSave'});
    try {
      edit('API');
      coordinator['external'](a.fileName, false);
      clock.tick(1500);
      await coordinator.idle();
      assert.deepEqual(observed, []);
      coordinator['saved'](b);
      await coordinator.idle();
      assert.deepEqual(observed, [[a.fileName]]);
      assert.deepEqual(checked, [[a.fileName, b.fileName]]);
      edit('second');
      editB('third');
      edit('final');
      assert.ok(runtime.deferred);
      coordinator['saved'](tracker.get(Uri.parse(a.uri))!);
      await coordinator.idle();
      assert.deepEqual(new Set(observed[1]), new Set([a.fileName, b.fileName]));
      assert.deepEqual(checked, [
        [a.fileName, b.fileName],
        [a.fileName, b.fileName],
      ]);
    } finally {
      await coordinator.dispose();
    }
  });

  for (const outcome of ['cancelled', 'rejected', 'partial']) {
    test(
      'a ' +
        outcome +
        ' rule profile cannot authorize sibling reuse or consume a warning',
      async () => {
        const messages: string[] = [];
        const {
          coordinator,
          host,
          session,
          runtime,
          edit,
          scheduler,
          checked,
          a,
          b,
        } = await observedTabs(settings, 'initial', {
          normal(event) {
            messages.push(event);
          },
          debug() {},
          verbose() {},
          error() {},
        });
        const hold = pause();
        const refresh = host.connection.refreshProject;
        const analyze = session.templates.analyzeFiles;
        const publish = host.output.publish;
        coordinator['server']!.watches = new ProjectWatches(() => {});
        const profile = {
          key: 'new',
          strict: false,
          rules: {},
          warning: 'Invalid profile',
        };
        host.connection.refreshProject = async (...args) => {
          if (args[3]?.documentEdit) await refresh(...args);
          const current = session.inputs()!;
          session.inputs = () => ({...current, ruleProfile: profile});
        };
        session.templates.analyzeFiles = async (...args) => {
          const results = await analyze(...args);
          if (checked.length === 1 && outcome === 'cancelled')
            await hold.wait();
          return results;
        };
        host.output.publish = (...args) => {
          if (checked.length === 1 && outcome === 'partial')
            return {status: 'partial', skippedDiagnostics: 1};
          if (checked.length === 1 && outcome === 'rejected')
            return {
              status: 'rejected',
              reason: 'untrackedResult',
              fileName: b.fileName,
            };
          return publish(...args);
        };
        try {
          const revision = runtime.acceptedRevision;
          edit('first');
          scheduler.promote(runtime);
          if (outcome === 'cancelled') await hold.entered;
          else await coordinator.idle();
          assert.equal(runtime.acceptedRevision, revision);
          assert.equal(runtime.acceptedProfileKey, undefined);
          assert.ok(!messages.includes('configuration.invalid'));
          edit('second');
          scheduler.promote(runtime);
          hold.release();
          await coordinator.idle();
          assert.deepEqual(checked, [
            [a.fileName, b.fileName],
            [a.fileName, b.fileName],
          ]);
          assert.equal(runtime.acceptedProfileKey, profile.key);
          assert.equal(runtime.acceptedRevision, runtime.revision);
          edit('third');
          scheduler.promote(runtime);
          await coordinator.idle();
          assert.deepEqual(checked.at(-1), [a.fileName]);
          assert.equal(
            messages.filter((x) => x === 'configuration.invalid').length,
            1
          );
        } finally {
          hold.release();
          await coordinator.dispose();
        }
      }
    );
  }

  for (const stage of ['activation', 'retirement', 'rules', 'enrichment']) {
    test('preserves pending impact through ' + stage, async () => {
      const {
        coordinator,
        scheduler,
        host,
        session,
        edit,
        starts,
        checked,
        displayed,
        runtime,
        a,
        b,
      } = await observedTabs();
      const hold = pause();
      const refresh = host.connection.refreshProject;
      const run = session.templates.analyzeFiles;
      host.connection.refreshProject = async (...args) => {
        await refresh(...args);
        if (starts.length === 1 && stage !== 'rules') {
          if (stage === 'enrichment') {
            const after = {...session.current()!, generation: 2};
            session.current = () => after;
          }
          await hold.wait();
        }
      };
      session.templates.analyzeFiles = async (...args) => {
        const result = await run(...args);
        if (starts.length === 1 && stage === 'rules') await hold.wait();
        return result;
      };
      try {
        const accepted = runtime.acceptedRevision;
        const first = stage === 'enrichment' ? 'body' : 'API';
        edit(first);
        scheduler.promote(runtime);
        await hold.entered;
        if (stage === 'activation') await coordinator['activate'](b);
        else {
          edit('new body');
          scheduler.promote(runtime);
        }
        assert.equal(runtime.acceptedRevision, accepted);
        hold.release();
        await coordinator.idle();
        assert.deepEqual(
          starts,
          stage === 'activation' ? [a.text] : [a.text, first]
        );
        assert.deepEqual(checked.at(-1), [a.fileName, b.fileName]);
        assert.deepEqual(displayed, [[a.fileName, b.fileName]]);
        assert.equal(runtime.stale, false);
      } finally {
        hold.release();
        await coordinator.dispose();
      }
    });
  }

  for (const failure of ['lag', 'rule error']) {
    test('one attempt budget for a current ' + failure, async () => {
      const {coordinator, host, session, edit, runtime} = await observedTabs();
      try {
        let attempts = 0;
        const refresh = host.connection.refreshProject;
        host.connection.refreshProject = async (...args) => {
          attempts++;
          if (failure === 'lag') throw new ServerSynchronizationError();
          return refresh(...args);
        };
        session.templates.analyzeFiles = async () => {
          throw new Error('test rule failed');
        };
        edit('current');
        clock.tick(500);
        await coordinator.idle();
        assert.equal(attempts, failure === 'lag' ? 5 : 1);
        assert.match(
          runtime.error ?? '',
          failure === 'lag' ? /synchronized/ : /test rule failed/
        );
      } finally {
        await coordinator.dispose();
      }
    });
  }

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

  for (const substitution of [false, true]) {
    test(
      'name delivery precedes rules across a chain starting with ' +
        (substitution ? 'a substitution' : 'static text'),
      async () => {
        const {coordinator, scheduler, uri, edit, publications} =
          await scheduling();
        const host = coordinator['host']!;
        const tracker = coordinator['tracker'];
        const runtime = coordinator['registry'].runtimes.get(project.id)!;
        const session = runtime.serverProject!;
        const doc = tracker.get(uri)!;
        const siblingUri = Uri.file('/app/b.ts');
        const sibling = {
          ...doc,
          uri: siblingUri.toString(true),
          fileName: siblingUri.fsPath,
          lifetime: Symbol(),
        };
        tracker['open'].set(sibling.uri, sibling);
        coordinator['associations'].set(sibling.uri, project.id);
        runtime.openFiles.add(sibling.uri);
        const evidence = runtime.published.get(doc.fileName)!;
        evidence.segments = [{start: 5, end: doc.text.length}];
        evidence.templates = [{start: 0, end: doc.text.length}];
        const retained = {
          fileName: sibling.fileName,
          sourceLength: sibling.text.length,
          diagnostics: [
            {
              fileName: sibling.fileName,
              severity: 'error' as const,
              message: 'Keep this problem',
              source: 'test',
              range: {start: 1, end: 3},
            },
          ],
          issues: [
            {
              fileName: sibling.fileName,
              code: 'unsupported',
              message: 'Uncertain markup',
            },
          ],
          segments: [],
          templates: [],
        };
        runtime.published.set(sibling.fileName, retained);
        const cleared: string[] = [];
        const prior: string[] = [];
        const checked: string[][] = [];
        const gate = pause();
        const original = session.templates.analyzeFile;
        const initialRevision = runtime.acceptedRevision;
        const initialCoverage = runtime.coverage;
        const sources = [doc.fileName, sibling.fileName];
        const inputs = {
          sources,
          roots: sources,
          extendedConfigs: [],
          references: [],
        };
        session.inputs = () => inputs;
        runtime.watches = subscription(inputs);
        host.output.clear = (entries) => cleared.push(...entries);
        const publish = host.output.publish;
        host.output.publish = (
          results,
          documents,
          retainedDocuments,
          restore
        ) => {
          assert.deepEqual(
            retainedDocuments?.map((value) => value.uri),
            [sibling.uri]
          );
          if (substitution) {
            assert.equal(restore?.size, 1);
            assert.equal(restore?.get(sibling.uri), retained.diagnostics);
          } else assert.equal(restore, undefined);
          return publish(results, documents, retainedDocuments, restore);
        };
        let live = true;
        host.output.current = (documents) => live && documents.length === 2;
        host.connection.refreshProject = async (
          resident,
          _files,
          _signal,
          options
        ) => {
          const evidence = options?.documentEdit;
          assert.ok(evidence);
          assert.equal(evidence.baseSnapshotId, resident.current()!.snapshotId);
          prior.push(evidence.previousText);
          const next = {...view(), snapshotId: 's' + prior.length};
          resident.current = () => next;
          resident.inputs = () => ({
            ...inputs,
            observedTransition: {
              baseSnapshotId: evidence.baseSnapshotId,
              files: [evidence.fileName],
              impact: 'local',
              stableInputs: true,
              generation: next.generation,
            },
          });
        };
        session.templates.analyzeFiles = async (files, options, names) => {
          checked.push([...files]);
          const current = session.current()!;
          assert.ok(names);
          const close = names((request) => {
            if (request.offset !== 1) return;
            request.deliver([
              {
                kind: 'attribute',
                label: 'trigger',
                insertText: 'trigger',
                range: {start: 0, end: 1},
              },
            ]);
          });
          try {
            if (checked.length === 1) await gate.wait();
            options?.signal?.throwIfAborted();
            return await Promise.all(
              files.map(async (file) => ({
                ...(await original(file)),
                snapshotId: current.snapshotId,
              }))
            );
          } finally {
            close();
          }
        };
        const queries = (
          version: number,
          offset = 1,
          signal = new AbortController().signal
        ) => coordinator.completion(uri, version, offset, signal);
        try {
          const firstText = substitution ? 'iniTial' : 'initiala';
          edit(firstText);
          const first = queries(2);
          const token = new AbortController();
          const cancelled = queries(2, 1, token.signal);
          token.abort();
          assert.equal(await cancelled, undefined);
          await gate.entered;
          const answer = await first;
          assert.equal(answer?.items[0]?.label, 'trigger');
          assert.ok(answer?.valid());
          assert.deepEqual((await queries(2))?.items, answer.items);
          assert.equal(runtime.coverage, initialCoverage);
          assert.equal(runtime.acceptedRevision, initialRevision);
          assert.deepEqual(publications, []);
          let released = false;
          const stale = queries(2, 2).then((value) => {
            released = true;
            return value;
          });
          const hover = coordinator.feature(
            uri,
            2,
            new AbortController().signal,
            async () => assert.fail('stale hover')
          );
          await Promise.resolve();
          assert.equal(released, false);
          live = false;
          assert.equal(answer.valid(), false);
          const rejected = queries(2);
          live = true;
          edit('initialab');
          edit('initialabc');
          assert.equal(answer.valid(), false);
          const next = queries(4);
          gate.release();
          assert.equal(await stale, undefined);
          assert.equal(await hover, undefined);
          assert.equal(await rejected, undefined);
          assert.equal((await next)?.items[0]?.label, 'trigger');
          await scheduler.settled();
          assert.deepEqual(prior, ['initial', firstText]);
          assert.deepEqual(checked, [[doc.fileName], [doc.fileName]]);
          assert.deepEqual(publications, ['initialabc']);
          assert.equal(runtime.published.get(sibling.fileName), retained);
          assert.ok(
            runtime.coverage?.analysis
              .get('unsupported')
              ?.owners.has(sibling.fileName)
          );
          assert.ok(cleared.includes(doc.uri));
          assert.equal(cleared.includes(sibling.uri), substitution);
          assert.equal(runtime.acceptedRevision, runtime.revision);
        } finally {
          gate.release();
          await coordinator.dispose();
        }
      }
    );
  }

  test('new contributor evidence expires the local proof and deferred requests cannot consume it', async () => {
    const {coordinator, uri, edit, starts} = await scheduling();
    const runtime = coordinator['registry'].runtimes.get(project.id)!;
    const file = uri.fsPath;
    runtime.watches = subscription({
      sources: [file],
      roots: [file],
      references: [],
      extendedConfigs: [],
    });
    runtime.published.get(file)!.segments = [{start: 0, end: 7}];
    try {
      edit('initial1');
      assert.ok(runtime.pendingEdit);
      coordinator['external']('/app/package.json', false);
      assert.equal(runtime.pendingEdit, undefined);
      assert.ok(runtime.structuralChange);
      coordinator.updateSettings({...settings, trigger: 'onSave'});
      edit('initial2');
      assert.equal(runtime.pendingEdit, undefined);
      assert.equal(
        await coordinator.completion(uri, 3, 1, new AbortController().signal),
        undefined
      );
      clock.tick(500);
      await coordinator['scheduler'].settled();
      assert.deepEqual(starts, []);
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
  beforeEach(() => {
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

  for (const trigger of ['onType', 'onSave'] as const) {
    test(
      'late metadata membership rechecks the owner once under ' + trigger,
      async () => {
        const {coordinator, runtime, edit, save, change, publications} =
          await isolated();
        const path = '/installed/node_modules/x/dist/element.js';
        const gate = pause();
        try {
          coordinator.updateSettings({...settings, trigger});
          await coordinator.idle();
          publications.length = 0;
          const second = new ProjectRuntime({
            key: 'other',
            currentDirectory: '/installed',
            kind: 'configured',
          });
          second.resident = false;
          const uri = Uri.file(path).toString(true);
          second.openFiles.add(uri);
          coordinator['registry'].runtimes.set('other', second);
          coordinator['associations'].set(uri, 'other');
          const connection = coordinator['host']!.connection;
          const attempts: (string | undefined)[] = [];
          connection.refreshProject = async (
            resident,
            _files,
            _signal,
            options
          ) => {
            attempts.push(options!.expected?.get(path));
            await options!.inspectInputs!(inputs);
            if (attempts.length === 1) await gate.wait();
            resident.inputs = () => ({...inputs, metadataFiles: [path]});
          };
          const source = "import 'x';";
          edit(source);
          if (trigger === 'onSave') save();
          clock.tick(500);
          await gate.entered;
          const modified = change(path);
          assert.equal(runtime.controller?.signal.aborted, false);
          gate.release();
          await coordinator.idle();
          if (trigger === 'onSave') {
            assert.deepEqual(publications, []);
            assert.deepEqual(attempts, [undefined]);
            assert.ok(runtime.deferred);
            const tracker = coordinator['tracker'];
            const saved = {...modified, isDirty: false};
            tracker['open'].set(uri, saved);
            tracker['dirty'].delete(uri);
            coordinator['saved'](saved);
            await coordinator.idle();
          }
          assert.deepEqual(attempts, [undefined, 'changed']);
          assert.deepEqual(publications, [source]);
          assert.equal(runtime.revision, runtime.acceptedRevision);
        } finally {
          gate.release();
          await coordinator.dispose();
        }
      }
    );
  }

  test('repeated guards for an excluded dirty tab do not walk supplemental paths', async () => {
    const {coordinator, runtime, uri, change} = await isolated();
    try {
      coordinator.updateSettings({...settings, trigger: 'onSave'});
      await coordinator.idle();
      let reads = 0;
      const paths = (extension: string) => {
        const list = Array.from(
          {length: 250},
          (_, i) => '/lib/packages/' + i + extension
        );
        const first = list[0]!;
        Object.defineProperty(list, 0, {
          get() {
            reads++;
            return first;
          },
        });
        return Object.freeze(list);
      };
      const current = {
        ...inputs,
        metadataFiles: paths('.js'),
        resolutionFiles: paths('/package.json'),
      };
      runtime.serverProject!.inputs = () => current;
      change(other);
      const valid = coordinator.featureGuard(uri);
      assert.ok(valid());
      reads = 0;
      for (let i = 0; i < 8; i++) assert.ok(valid());
      assert.equal(reads, 0);
      change(current.metadataFiles[0]!);
      assert.ok(!valid());
    } finally {
      await coordinator.dispose();
    }
  });

  test('onSave defers a contributor newly admitted after its owner changed imports', async () => {
    const {
      coordinator,
      runtime,
      scheduler,
      edit,
      save,
      change,
      publications,
      uri,
    } = await isolated();
    const gate = pause();
    try {
      coordinator.updateSettings({...settings, trigger: 'onSave'});
      await coordinator.idle();
      publications.length = 0;
      const next = {...inputs, sources: [...inputs.sources, other]};
      const connection = coordinator['host']!.connection;
      let attempts = 0;
      connection.refreshProject = async (
        resident,
        _files,
        _signal,
        options
      ) => {
        attempts++;
        await options!.inspectInputs!(next);
        resident.inputs = () => next;
      };
      const held = scheduler.serialize(gate.wait, runtime);
      await gate.entered;
      const source = "import '../independent/b.js';";
      edit(source);
      save();
      const modified = change(other);
      const second = new ProjectRuntime({
        key: 'other',
        currentDirectory: '/independent',
        kind: 'configured',
      });
      second.resident = false;
      second.openFiles.add(modified.uri);
      coordinator['registry'].runtimes.set('other', second);
      coordinator['associations'].set(modified.uri, 'other');
      assert.ok(!runtime.deferred);
      gate.release();
      await held;
      await coordinator.idle();
      assert.equal(attempts, 1);
      assert.deepEqual(publications, []);
      assert.ok(runtime.deferred && runtime.stale);
      assert.equal(
        await coordinator.feature(
          uri,
          2,
          new AbortController().signal,
          async () => 42
        ),
        undefined
      );
      const tracker = coordinator['tracker'];
      const saved = {...modified, isDirty: false};
      tracker['open'].set(saved.uri, saved);
      tracker['dirty'].delete(saved.uri);
      coordinator['saved'](saved);
      await coordinator.idle();
      assert.deepEqual(publications, [source]);
      assert.equal(attempts, 2);
      assert.ok(!runtime.deferred && !runtime.stale);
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

  function observe(
    coordinator: EditorAnalysisCoordinator,
    runtime: ProjectRuntime,
    previous: ServerProjectInputs
  ) {
    const watches = new ProjectWatches(() => {});
    coordinator['server']!.watches = watches;
    runtime.watches = watches.retain(previous, []);
    runtime.serverProject!.inputs = () => previous;
  }

  test('membership admission resolves just the new file when an unrelated tab changes', async () => {
    const {coordinator, runtime, edit, publications} = await isolated();
    const previous = {
      ...inputs,
      sources: [
        ...inputs.sources,
        ...Array.from({length: 64}, (_, i) => '/app/file' + i + '.ts'),
      ],
      resolutionFiles: [],
    };
    const next = {...previous, sources: [...previous.sources, '/app/added.ts']};
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    observe(coordinator, runtime, previous);
    coordinator['work'].counters = () => work;
    const outsider = Uri.file(other).toString(true);
    coordinator['host']!.connection.refreshProject = async (
      resident,
      _files,
      _signal,
      options
    ) => {
      assert.ok(options?.documentEdit);
      coordinator['tracker']['open'].set(outsider, {
        uri: outsider,
        fileName: other,
        text: 'edited',
        version: 2,
        lifetime: Symbol(),
        isDirty: true,
      });
      await options.inspectInputs!(next);
      resident.inputs = () => next;
    };
    try {
      edit("import './added.js'");
      clock.tick(500);
      await coordinator.idle();
      assert.deepEqual(publications, ["import './added.js'"]);
      assert.equal(work.counts.physicalChecks, 1);
    } finally {
      await coordinator.dispose();
    }
  });

  test('retiring a program retains pre-event identities through a membership change', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'watched-retirement-'))
    );
    const output = join(root, 'output.js');
    const target = join(root, 'after.js');
    const {coordinator, runtime, edit, publications} = await isolated();
    const gate = pause();
    const previous = {...inputs, metadataFiles: [output]};
    const tentative = {
      ...inputs,
      sources: [...inputs.sources, '/app/added.ts'],
    };
    const next = {...tentative, metadataFiles: previous.metadataFiles};
    let attempts = 0;
    try {
      await writeFile(output, 'old');
      await writeFile(target, 'new');
      const uri = Uri.file(target).toString(true);
      coordinator['tracker']['open'].set(uri, {
        uri,
        fileName: target,
        text: 'new',
        version: 1,
        isDirty: false,
        lifetime: Symbol(),
      });
      observe(coordinator, runtime, previous);
      coordinator['host']!.connection.refreshProject = async (
        resident,
        _files,
        _signal,
        options
      ) => {
        await options!.inspectInputs!(tentative);
        resident.inputs = () => next;
        if (!attempts++) await gate.wait();
      };
      edit("import './added.js'");
      clock.tick(500);
      await gate.entered;
      const signal = runtime.controller!.signal;
      await symlink(target, join(root, 'replacement'));
      await rename(join(root, 'replacement'), output);
      coordinator['external'](output, false);
      assert.ok(signal.aborted);
      assert.ok(runtime.structuralChange);
      assert.ok(runtime.pending);
      assert.deepEqual(publications, []);
      gate.release();
      clock.tick(500);
      await coordinator.idle();
      assert.equal(attempts, 2);
      assert.deepEqual(publications, ["import './added.js'"]);
    } finally {
      gate.release();
      await coordinator.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });

  test('an import followed by an edit during rules carries the admitted program and checks every consumer', async () => {
    const {
      coordinator,
      runtime,
      host,
      session,
      edit,
      starts,
      checked,
      a,
      b,
      displayed,
    } = await observedTabs();
    const original = session.inputs()!;
    const added = {
      ...original,
      sources: [...original.sources, '/app/optional.ts'],
    };
    observe(coordinator, runtime, original);
    const refresh = host.connection.refreshProject;
    const rules = session.templates.analyzeFiles;
    const gate = pause();
    const text = "import './optional.js'";
    const accepted = runtime.acceptedRevision;
    host.connection.refreshProject = async (
      resident,
      files,
      signal,
      options
    ) => {
      await options!.inspectInputs!(added);
      await refresh.call(host.connection, resident, files, signal, options);
      const change = resident.inputs()!.observedTransition!;
      const transition = {...change, stableInputs: starts.length !== 1};
      const next = {...added, observedTransition: transition};
      resident.inputs = () => next;
    };
    session.templates.analyzeFiles = async (...args) => {
      if (starts.length === 1) await gate.wait();
      return rules(...args);
    };
    try {
      edit(text);
      clock.tick(500);
      await gate.entered;
      assert.equal(runtime.acceptedRevision, accepted);
      edit(text + ';');
      assert.equal(runtime.pendingEdit?.before.text, text);
      assert.equal(runtime.pendingEdit?.prior.required, 'all');
      gate.release();
      clock.tick(500);
      await coordinator.idle();
      assert.deepEqual(starts, ['initial', text]);
      assert.deepEqual(checked.at(-1), [a.fileName, b.fileName]);
      assert.deepEqual(displayed, [[a.fileName, b.fileName]]);
      assert.equal(runtime.acceptedRevision, runtime.revision);
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('a new registration opened in a different project still invalidates an old exclusion', async () => {
    const {coordinator, runtime, uri} = await isolated();
    const file = '/app/new-registration.ts';
    const key = Uri.file(file).toString(true);
    const current = coordinator.featureGuard(uri);
    coordinator['tracker']['open'].set(key, {
      fileName: file,
      uri: key,
      text: 'register()',
      version: 1,
      lifetime: Symbol(),
      isDirty: false,
    });
    coordinator['registry'].associations.set(key, 'another owner');
    try {
      coordinator['external'](file, true);
      assert.ok(!current());
      assert.ok(runtime.structuralChange);
      assert.ok(runtime.restoreFiles.has(file));
      assert.ok(runtime.pending);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a supplemental package artifact follows a tracked directory alias through edit, save and close', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'watched-metadata-'))
    );
    const dist = join(root, 'store');
    const link = join(root, 'node_modules', 'pkg');
    const logical = join(link, 'output.js');
    const file = join(dist, 'output.js');
    const {coordinator, runtime, change, publications} = await isolated();
    try {
      await mkdir(dist);
      await mkdir(join(root, 'node_modules'));
      await writeFile(file, 'initial');
      await symlink(dist, link, 'dir');
      const previous = {...inputs, metadataFiles: [file]};
      observe(coordinator, runtime, previous);
      const tracker = coordinator['tracker'];
      const dirty = change(logical);
      assert.ok(runtime.stale && runtime.pending);
      clock.tick(500);
      await coordinator.idle();
      assert.deepEqual(publications, ['initial']);
      assert.deepEqual(
        [...runtime.openFiles],
        [Uri.file('/app/app.ts').toString(true)]
      );
      const saved = {...dirty, isDirty: false};
      await writeFile(file, dirty.text);
      tracker['open'].set(saved.uri, saved);
      tracker['dirty'].delete(saved.uri);
      coordinator['saved'](saved);
      coordinator['external'](file, false);
      await coordinator.idle();
      assert.equal(publications.length, 2);
      assert.ok(!runtime.pending && !runtime.stale);
      tracker['open'].delete(saved.uri);
      coordinator['closed'](saved);
      await coordinator.idle();
      assert.equal(publications.length, 3);
      assert.ok(!runtime.stale);
      coordinator['external'](file, false);
      assert.ok(!runtime.pending);
      await writeFile(file, 'new build');
      coordinator['external'](file, false);
      assert.ok(runtime.pending);
    } finally {
      await coordinator.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });

  for (const kind of ['directory', 'manifest'] as const) {
    test(
      'a physical source creation observes only a verified ' + kind + ' link',
      async () => {
        const root = await realpath(
          await mkdtemp(join(tmpdir(), 'watched-first-'))
        );
        const real = join(root, 'store', 'lib');
        const lexical = join(root, 'app', 'node_modules', 'lib');
        const physical = join(real, 'index.d.ts');
        const manifest = 'package.json';
        const {coordinator, runtime, uri} = await isolated();
        try {
          await mkdir(real, {recursive: true});
          await mkdir(join(root, 'app', 'node_modules'), {recursive: true});
          await writeFile(join(real, manifest), '{}');
          if (kind === 'directory') await symlink(real, lexical, 'dir');
          else {
            await mkdir(lexical);
            await symlink(
              join(real, manifest),
              join(lexical, manifest),
              'file'
            );
          }
          const observed = {
            ...inputs,
            resolutionFiles: [join(lexical, manifest)],
            lookupDirectories: [lexical],
          };
          runtime.serverProject!.inputs = () => observed;
          runtime.watches = subscription(observed);
          assert.ok(runtime.watches.paths.directories.has(real));
          const current = coordinator.featureGuard(uri);
          await writeFile(physical, 'export type New = true;');
          coordinator['external'](physical, true, real);
          assert.equal(current(), kind !== 'directory');
          assert.equal(!!runtime.pending, kind === 'directory');
          assert.equal(
            runtime.resolutionChanges.has(physical),
            kind === 'directory'
          );
          assert.equal(
            runtime.resolutionChanges.has(join(lexical, 'index.d.ts')),
            kind === 'directory'
          );
        } finally {
          await coordinator.dispose();
          await rm(root, {recursive: true, force: true});
        }
      }
    );
  }

  test('a shared supplemental directory only invalidates residents that can acquire the new source', async () => {
    const {coordinator, runtime, uri} = await isolated();
    const file = '/parent/new.ts';
    const watched = {
      ...inputs,
      resolutionFiles: ['/parent/package.json'],
      lookupDirectories: [],
    };
    runtime.serverProject!.inputs = () => watched;
    runtime.watches = subscription(watched);
    const second = new ProjectRuntime({
      key: 'second',
      kind: 'configured',
      currentDirectory: '/independent',
    });
    second.openFiles.add(Uri.file(other).toString(true));
    second.serverProject = candidate();
    second.serverProject.inputs = () => ({
      ...watched,
      configFileName: '/independent/tsconfig.json',
      lookupDirectories: ['/parent'],
    });
    coordinator['registry'].runtimes.set(second.association.key, second);
    try {
      const current = coordinator.featureGuard(uri);
      coordinator['external'](file, true, '/parent');
      assert.ok(current());
      assert.equal(runtime.pending, undefined);
      assert.ok(second.pending);
      assert.ok(second.restoreFiles.has(file));
      second.resident = false;
      coordinator['external'](file, true, '/parent');
      assert.ok(current());
      coordinator['external']('/parent/package.json', true, '/parent');
      assert.ok(!current());
      assert.ok(runtime.resolutionChanges.has('/parent/package.json'));
    } finally {
      await coordinator.dispose();
    }
  });

  for (const [name, file, origin] of [
    ['the workspace glob', '/outside/new.ts', undefined],
    ['the config directory', '/app/first.ts', '/app'],
    ['a source directory', '/shared/another.ts', '/shared'],
    ['a project reference', '/lib/new.ts', '/lib'],
    ['an unresolved relative import', '/outside/new.ts', '/outside'],
    ['a provisional acquisition', '/outside/new.ts', '/outside'],
    ['an uncertain configuration', '/outside/new.ts', '/outside'],
    ['a removed source', '/outside/new.ts', '/outside'],
  ] as const) {
    test('new source events stay observable for ' + name, async () => {
      const {coordinator, runtime, uri} = await isolated();
      const watched = {
        ...inputs,
        resolutionFiles: ['/outside/package.json'],
        lookupDirectories:
          name === 'an unresolved relative import' ? ['/outside'] : [],
      };
      runtime.serverProject!.inputs = () =>
        name === 'an uncertain configuration' ? inputs : watched;
      if (name === 'a provisional acquisition')
        runtime.candidateInputs = inputs;
      if (name === 'a removed source') runtime.removedSources.add(file);
      try {
        const current = coordinator.featureGuard(uri);
        coordinator['external'](file, true, origin);
        assert.ok(!current());
        assert.ok(runtime.pending);
        assert.ok(runtime.restoreFiles.has(file));
      } finally {
        await coordinator.dispose();
      }
    });
  }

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

  test('a background model revokes only a contributing proof without starting analysis', async () => {
    const {coordinator, runtime, starts, uri, edit, publications} =
      await isolated();
    const tracker = coordinator['tracker'];
    const current = coordinator.featureGuard(uri);
    const change = (file: string, scheme = 'file') =>
      tracker['changeDocument']({
        uri: Uri.file(file).with({scheme}),
        fileName: file,
        languageId: 'typescript',
      } as import('vscode').TextDocument);
    try {
      change(other);
      change(shared, 'git');
      assert.ok(current());
      change(shared);
      assert.ok(!current());
      assert.ok(runtime.hiddenChange);
      assert.equal(runtime.pending, undefined);
      clock.tick(700);
      await coordinator.idle();
      assert.deepEqual(starts, []);
      assert.equal(tracker.documents().length, 1);
      assert.equal(tracker.dirtyDocuments().length, 0);
      edit('updated');
      assert.equal(runtime.pendingEdit, undefined);
      clock.tick(500);
      await coordinator.idle();
      assert.deepEqual(starts, ['updated']);
      assert.deepEqual(publications, ['updated']);
      assert.ok(!runtime.hiddenChange);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a disk event during the first publication uses tentative observations', async () => {
    const {coordinator, runtime} = await isolated();
    const manifest = '/external/ui/custom-elements.json';
    runtime.candidateInputs = {...inputs, metadataFiles: [manifest]};
    runtime.serverProject = undefined;
    try {
      coordinator['external']('/external/ui/new-dir', true);
      coordinator['external']('/external/ui/image.dat', true);
      coordinator['external']('/external/ui/unrelated.json', true);
      assert.equal(runtime.pending, undefined);
      coordinator['external'](manifest, false);
      assert.ok(runtime.pending);
      assert.equal(runtime.restoreFiles.size, 0);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a single directory link replacement requires synchronized text of its observed sources', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'watched-alias-'))
    );
    const linked = join(root, 'linked');
    const source = join(linked, 'component.ts');
    const {coordinator, runtime, publications} = await isolated();
    const original = coordinator['host']!.connection.refreshProject;
    try {
      for (const name of ['old', 'new']) {
        await mkdir(join(root, name));
        await writeFile(join(root, name, 'component.ts'), name);
      }
      await symlink(join(root, 'old'), linked, 'dir');
      const observed = {...inputs, sources: [...inputs.sources, source]};
      runtime.serverProject!.inputs = () => observed;
      observedPaths(observed);
      // A watch rescan can announce an unchanged ancestor twice.
      const revision = runtime.revision;
      coordinator['external'](linked, false, root);
      coordinator['external'](linked, true, root);
      assert.equal(runtime.revision, revision);
      assert.equal(runtime.pending, undefined);
      assert.equal(runtime.restoreFiles.size, 0);
      await symlink(join(root, 'new'), join(root, 'replacement'), 'dir');
      await rename(join(root, 'replacement'), linked);
      let verified = false;
      coordinator['host']!.connection.refreshProject = async function (
        resident,
        files,
        signal,
        options
      ) {
        assert.equal(options?.expected?.get(source), 'new');
        verified = true;
        return original.call(this, resident, files, signal, options);
      };
      coordinator['external'](linked, true);
      assert.ok(runtime.restoreFiles.has(source));
      assert.ok(!runtime.restoreFiles.has(linked));
      clock.tick(100);
      await coordinator.idle();
      assert.ok(verified);
      assert.deepEqual(publications, ['initial']);
    } finally {
      await coordinator.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });

  for (const kind of [
    'link',
    'source',
    'metadata',
    'metadata alias',
  ] as const) {
    test(
      'replacing an observed ' +
        kind +
        ' input with a link to an open file is not a duplicate save',
      async () => {
        const root = await realpath(
          await mkdtemp(join(tmpdir(), 'watched-target-'))
        );
        const metadata = kind === 'metadata' || kind === 'metadata alias';
        const linked = join(root, metadata ? 'output.js' : 'linked.ts');
        const before = join(root, 'before.ts');
        const after = join(root, 'after.ts');
        const {coordinator, runtime, publications} = await isolated();
        const original = coordinator['host']!.connection.refreshProject;
        try {
          await writeFile(before, 'old');
          await writeFile(after, 'new');
          if (kind === 'link') await symlink(before, linked);
          else await writeFile(linked, 'old');
          let artifact = linked;
          if (kind === 'metadata alias') {
            await symlink(root, join(root, 'alias'), 'dir');
            artifact = join(root, 'alias', 'output.js');
          }
          const observed = metadata
            ? {
                ...inputs,
                sources: [...inputs.sources, after],
                metadataFiles: [artifact],
              }
            : {...inputs, sources: [...inputs.sources, after, linked]};
          runtime.serverProject!.inputs = () => observed;
          const subscription = observedPaths(observed);
          runtime.serverProject!.inputs = () => ({...observed});
          // The tentative program has the same sources and no supplemental
          // metadata. It must not replace the live subscription evidence.
          runtime.candidateInputs = {...inputs, sources: observed.sources};
          const uri = Uri.file(after).toString(true);
          coordinator['tracker']['open'].set(uri, {
            uri,
            fileName: after,
            text: 'new',
            version: 1,
            lifetime: Symbol(),
            isDirty: false,
          });
          const stale = coordinator.featureGuard(Uri.file('/app/app.ts'));
          await symlink(after, join(root, 'replacement'));
          await rename(join(root, 'replacement'), linked);
          let verified = false;
          coordinator['host']!.connection.refreshProject = async function (
            resident,
            files,
            signal,
            options
          ) {
            assert.equal(
              options?.expected?.get(linked),
              metadata ? undefined : 'new'
            );
            verified = true;
            return original.call(this, resident, files, signal, options);
          };
          observedPaths(runtime.candidateInputs);
          assert.equal(
            observedPaths(runtime.serverProject!.inputs()!),
            subscription
          );
          coordinator['external'](linked, false);
          assert.equal(runtime.restoreFiles.has(linked), !metadata);
          assert.equal(runtime.externalSources.has(linked), !metadata);
          assert.ok(runtime.structuralChange);
          assert.ok(!stale());
          clock.tick(100);
          await coordinator.idle();
          assert.ok(verified);
          assert.deepEqual(publications, ['initial']);
        } finally {
          await coordinator.dispose();
          await rm(root, {recursive: true, force: true});
        }
      }
    );
  }

  test('one physical replacement verifies every former source name across acquisition retries', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'watched-aliases-'))
    );
    const physical = join(root, 'pkg', 'component.ts');
    const after = join(root, 'after.ts');
    const aliases = ['first', 'second'].map((name) =>
      join(root, name, 'component.ts')
    );
    const {coordinator, runtime, publications} = await isolated();
    const original = coordinator['host']!.connection.refreshProject;
    try {
      await mkdir(join(root, 'pkg'));
      await writeFile(physical, 'old');
      await writeFile(after, 'new');
      for (const dir of ['first', 'second'])
        await symlink(join(root, 'pkg'), join(root, dir), 'dir');
      const observed = {
        ...inputs,
        sources: [...inputs.sources, after, ...aliases],
      };
      runtime.serverProject!.inputs = () => observed;
      observedPaths(observed);
      const uri = Uri.file(after).toString(true);
      coordinator['tracker']['open'].set(uri, {
        uri,
        fileName: after,
        text: 'new',
        version: 1,
        lifetime: Symbol(),
        isDirty: false,
      });
      await symlink(after, join(root, 'replacement'));
      await rename(join(root, 'replacement'), physical);
      let attempts = 0;
      coordinator['host']!.connection.refreshProject = async function (
        resident,
        files,
        signal,
        options
      ) {
        const candidate = {...observed, sources: [...observed.sources]};
        const extra = await options?.inspectInputs?.(candidate);
        attempts++;
        for (const path of aliases) {
          const expected = options?.expected?.get(path) ?? extra?.get(path);
          assert.equal(expected, 'new', path);
          if (attempts === 1 && path === aliases[1]) {
            assert.deepEqual(publications, []);
            throw new ServerSynchronizationError(path);
          }
        }
        return original.call(this, resident, files, signal, options);
      };
      coordinator['external'](physical, false);
      for (const name of aliases)
        assert.ok(runtime.restoreFiles.has(name), name);
      assert.ok(!runtime.restoreFiles.has(after));
      clock.tick(100);
      await coordinator.idle();
      assert.equal(attempts, 2);
      assert.deepEqual(publications, ['initial']);
    } finally {
      await coordinator.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });

  test('the first tentative package change survives cancellation until the next validated lease', async () => {
    const {coordinator, runtime} = await isolated();
    const root = '/external/node_modules/@test/router';
    const manifest = root + '/package.json';
    runtime.serverProject = undefined;
    runtime.candidateInputs = {
      ...inputs,
      sources: [
        ...inputs.sources,
        root + '/dist/left.d.ts',
        root + '/dist/right.d.ts',
      ],
    };
    const acquire = coordinator['host']!.connection.openProject;
    const observed: string[] = [];
    coordinator['host']!.connection.openProject = async function (
      owner,
      files,
      signal,
      options
    ) {
      observed.push(...(options?.resolutionChanges ?? []));
      return acquire.call(this, owner, files, signal, options);
    };
    try {
      coordinator['external'](manifest, false);
      assert.ok(runtime.resolutionChanges.has(manifest));
      assert.ok(runtime.pending);
      runtime.candidateInputs = undefined;
      clock.tick(100);
      await coordinator.idle();
      assert.deepEqual(observed, [manifest]);
      assert.equal(runtime.resolutionChanges.size, 0);
    } finally {
      await coordinator.dispose();
    }
  });

  test('a contributing version can veto early and ordinary answers without becoming a template consumer', async () => {
    const {coordinator, runtime, edit, uri, publications} = await isolated();
    const tracker = coordinator['tracker'];
    const host = coordinator['host']!;
    const contributor = Uri.file(shared).toString(true);
    const model = {
      uri: contributor,
      fileName: shared,
      isDirty: true,
      text: 'old',
      version: 1,
      lifetime: Symbol(),
    };
    tracker['open'].set(contributor, model);
    const initial = runtime.acceptedRevision;
    const coverage = runtime.coverage;
    const restored: string[] = [];
    coordinator['server']!.refreshDocument = (uri) => {
      restored.push(uri);
    };
    const session = runtime.serverProject!;
    const read = session.templates.analyzeFile.bind(session.templates);
    runtime.watches = subscription(inputs);
    runtime.published.get(uri.fsPath)!.segments = [{start: 0, end: 7}];
    const gate = pause();
    let version = 1;
    host.output.current = (docs) =>
      docs.every((doc) => doc.uri !== contributor || doc.version === version);
    host.output.outdated = (docs) =>
      docs.find((doc) => doc.uri === contributor && doc.version !== version)
        ?.uri;
    host.output.publish = (_results, checked, retained) => {
      assert.deepEqual(
        checked.map((doc) => doc.fileName),
        [uri.fsPath]
      );
      assert.ok(retained?.some((doc) => doc.uri === contributor));
      return {
        status: 'rejected',
        reason: 'versionMismatch',
        fileName: shared,
        uri: contributor,
      };
    };
    host.connection.refreshProject = async (
      _project,
      _files,
      _signal,
      options
    ) => {
      const change = options?.documentEdit;
      assert.ok(change);
      session.inputs = () => ({
        ...inputs,
        observedTransition: {
          baseSnapshotId: change.baseSnapshotId,
          files: [change.fileName],
          impact: 'local',
          stableInputs: true,
          generation: session.current()!.generation,
        },
      });
    };
    session.templates.analyzeFiles = async (files, _options, names) => {
      assert.ok(names);
      await gate.wait();
      const close = names((request) =>
        request.deliver([
          {
            kind: 'attribute',
            label: 'trigger',
            insertText: 'trigger',
            range: {start: 0, end: 1},
          },
        ])
      );
      close();
      return Promise.all(files.map((file) => read(file)));
    };
    session.templates.complete = async () =>
      assert.fail('stale ordinary completion');
    try {
      edit('initial1');
      const pending = coordinator.completion(
        uri,
        2,
        1,
        new AbortController().signal
      );
      await gate.entered;
      version = 2;
      gate.release();
      assert.equal(await pending, undefined);
      await coordinator.idle();
      assert.ok(restored.includes(contributor));
      assert.deepEqual(publications, []);
      assert.equal(runtime.acceptedRevision, initial);
      assert.equal(runtime.coverage, coverage);
      assert.ok(!coordinator.featureGuard(uri)());
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('restores every TS7 config spelling when a linked base changes or disappears', async () => {
    const {coordinator, runtime} = await isolated();
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'watched-profile-'))
    );
    const source = join(root, 'source');
    const target = join(source, 'actual.json');
    const base = join(root, 'base.json');
    const pkg = join(root, 'config');
    const inherited = join(pkg, 'actual.json');
    try {
      await mkdir(source);
      await writeFile(target, '{}');
      await symlink(target, base);
      await symlink(source, pkg, 'dir');
      const observed = {...inputs, extendedConfigs: [base, inherited]};
      runtime.serverProject!.inputs = () => observed;
      runtime.watches = subscription(observed);
      for (const remove of [false, true]) {
        if (remove) await rm(target);
        runtime.restoreFiles.clear();
        coordinator['external'](target, remove);
        assert.ok(runtime.structuralChange);
        assert.ok(runtime.restoreFiles.has(base));
        assert.ok(runtime.restoreFiles.has(inherited));
      }
      runtime.restoreFiles.clear();
      coordinator['external'](pkg, true);
      assert.ok(runtime.restoreFiles.has(inherited));
      assert.ok(!runtime.restoreFiles.has(pkg));
    } finally {
      await coordinator.dispose();
      await rm(root, {recursive: true, force: true});
    }
  });

  test('limits package changes to the observed project and keeps directories out of source reads', async () => {
    const {coordinator, runtime, uri} = await isolated();
    const manifest = '/external/alias/package.json';
    const current = coordinator.featureGuard(uri);
    runtime.serverProject!.inputs = () => ({
      ...inputs,
      resolutionFiles: [manifest],
    });
    try {
      coordinator['external'](
        '/another/node_modules/other/package.json',
        false
      );
      coordinator['external']('/app/new-directory', true);
      assert.ok(current());
      coordinator['external'](manifest, false);
      assert.ok(!current());
      assert.ok(runtime.structuralChange);
      assert.ok(runtime.resolutionChanges.has(manifest));
      assert.equal(runtime.restoreFiles.size, 0);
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
        ...subscription(inputs),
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

suite('Work summaries for scheduled editor actions', () => {
  beforeEach(() => {
    clock = new TestClock();
  });

  function capture() {
    const rows: Readonly<Record<string, unknown>>[] = [];
    const logger: CoordinatorLogger = {
      debugEnabled: true,
      debugSession: Symbol(),
      normal() {},
      verbose() {},
      error() {},
      debug(event, fields) {
        if (event.startsWith('work.')) rows.push({event, ...fields});
      },
    };
    return {
      logger,
      rows,
      select: (name: string) =>
        rows.filter((row) => row.event === 'work.' + name),
    };
  }

  test('unrouted edits retain policy and a bounded tail of events until the first save', async () => {
    const {logger, select} = capture();
    const {coordinator, close, uri, router} = await scheduling(
      {...settings, trigger: 'onSave'},
      'initial',
      logger
    );
    const tracker = coordinator['tracker'];
    const gate = pause();
    try {
      let current = {...tracker.get(uri)!, lifetime: Symbol()};
      close();
      await coordinator.idle();
      const previous = select('analysis').length;
      const route = router.associate;
      router.associate = async () => {
        await gate.wait();
        return route();
      };
      tracker['open'].set(current.uri, current);
      coordinator['opened'](current);
      await gate.entered;
      for (let i = 0; i < 12; i++) {
        current = {...current, text: 'step' + i, version: i + 2, isDirty: true};
        tracker['open'].set(current.uri, current);
        tracker['dirty'].set(current.uri, current);
        coordinator['changed'](current);
      }
      gate.release();
      await coordinator.idle();
      assert.equal(select('analysis').length, previous);
      const edits = select('document').filter((row) => row.action === 'edit');
      const scheduled = select('scheduled').filter((row) =>
        edits.some((item) => item.id === row.eventId)
      );
      assert.equal(scheduled.length, 8);
      assert.ok(scheduled.every((row) => row.deferred === true));
      current = {...current, isDirty: false};
      tracker['open'].set(current.uri, current);
      tracker['dirty'].delete(current.uri);
      coordinator['saved'](current);
      await coordinator.idle();
      const accepted = select('analysis').at(-1)!;
      assert.equal(accepted.eventCount, 14);
      assert.deepEqual(
        accepted.events,
        select('document')
          .slice(-8)
          .map((row) => row.id)
      );
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('events during initial routing follow the document lifetime into the first analysis', async () => {
    const {logger, select} = capture();
    const {coordinator, close, uri, router} = await scheduling(
      settings,
      'initial',
      logger
    );
    const tracker = coordinator['tracker'];
    const original = tracker.get(uri)!;
    const gate = pause();
    try {
      close();
      await coordinator.idle();
      const route = router.associate;
      router.associate = async () => {
        await gate.wait();
        return route();
      };
      function reopen() {
        const doc = {...original, lifetime: Symbol()};
        tracker['open'].set(doc.uri, doc);
        coordinator['opened'](doc);
        const first = select('document').at(-1)!.id;
        for (const text of ['a', 'ab']) {
          const updated = {
            ...doc,
            text,
            version: doc.version + text.length,
            isDirty: true,
          };
          tracker['open'].set(doc.uri, updated);
          coordinator['changed'](updated);
        }
        return first;
      }
      const superseded = reopen();
      await gate.entered;
      const old = tracker.get(uri)!;
      tracker['open'].delete(old.uri);
      coordinator['closed'](old);
      const current = reopen();
      const tail = select('document')
        .slice(-3)
        .map((row) => row.id);
      assert.equal(tail[0], current);
      assert.ok(!tail.includes(superseded));
      gate.release();
      await coordinator.idle();
      const run = select('analysis').at(-1)!;
      assert.equal(run.outcome, 'accepted');
      assert.deepEqual(run.events, tail);
      assert.equal(run.eventCount, 3);
      assert.equal(run.action, 'edit');
      assert.deepEqual(
        select('scheduled')
          .filter((row) => row.run === run.id)
          .map((row) => row.eventId),
        tail
      );
    } finally {
      gate.release();
      await coordinator.dispose();
    }
  });

  test('a cancelled and a live request share one coalesced run and report distinct replies', async () => {
    const {logger, rows, select} = capture();
    const {coordinator, scheduler, starts, uri, edit, close} = await scheduling(
      settings,
      'private-initial',
      logger
    );
    const gate = pause();
    const held = scheduler.serialize(gate.wait);
    try {
      const open = select('analysis')[0]!;
      assert.equal(open.action, 'open');
      assert.equal(open.outcome, 'accepted');
      assert.equal(open.file, uri.fsPath);
      const routing = select('routing');
      assert.equal(routing.length, 1);
      assert.equal(routing[0]!.outcome, 'resolved');
      assert.deepEqual(open.events, [routing[0]!.eventId]);
      for (let i = 0; i < 10; i++) edit('private-edit-' + i);
      const token = new AbortController();
      const cancelled = coordinator.completion(uri, 11, 3, token.signal);
      const live = coordinator.completion(
        uri,
        11,
        3,
        new AbortController().signal
      );
      token.abort();
      assert.equal(await cancelled, undefined);
      assert.equal(select('feature').length, 1);
      assert.deepEqual(starts, []);
      gate.release();
      assert.deepEqual((await live)?.items, []);
      await coordinator.idle();
      assert.deepEqual(starts, ['private-edit-9']);
      const runs = select('analysis');
      assert.equal(runs.length, 2);
      const run = runs[1]!;
      assert.equal(run.outcome, 'accepted');
      assert.equal(run.project, open.project);
      assert.notEqual(run.id, open.id);
      assert.equal(run.action, 'edit');
      assert.equal(run.eventCount, 10);
      assert.equal(run.counts, null);
      const edits = select('document').filter((row) => row.action === 'edit');
      assert.deepEqual(
        run.events,
        edits.slice(-8).map((row) => row.id)
      );
      assert.deepEqual(
        select('scheduled')
          .filter((row) => row.run === run.id)
          .map((row) => row.eventId),
        edits.map((row) => row.id)
      );
      const features = select('feature');
      assert.equal(features.length, 2);
      assert.notEqual(features[0]!.id, features[1]!.id);
      assert.deepEqual(
        features.map((row) => row.outcome),
        ['cancelled', 'empty']
      );
      for (const row of features) {
        assert.equal(row.run, run.id);
        assert.equal(row.project, run.project);
        assert.equal(row.revision, run.revision);
        assert.equal(row.file, uri.fsPath);
        assert.equal(row.version, 11);
        assert.equal(row.offset, 3);
        assert.equal(row.kind, 'completion');
        assert.equal(row.results, 0);
        assert.equal(row.counts, null);
      }
      close();
      await coordinator.idle();
      assert.equal(select('document').at(-1)?.action, 'close');
      assert.doesNotMatch(JSON.stringify(rows), /private-/);
    } finally {
      gate.release();
      await held;
      await coordinator.dispose();
    }
  });

  test('deferral, failed queries, ordinary empty queries and a later stale edit are distinct', async () => {
    const {logger, select} = capture();
    const {coordinator, uri, edit, save} = await scheduling(
      {...settings, trigger: 'onSave'},
      'untouched',
      logger
    );
    const signal = new AbortController().signal;
    try {
      edit('deferred');
      assert.equal(await coordinator.completion(uri, 2, 3, signal), undefined);
      assert.equal(select('feature').at(-1)?.outcome, 'deferred');
      assert.equal(select('analysis').length, 1);
      save();
      await coordinator.idle();
      const run = select('analysis').at(-1)!;
      assert.equal(run.action, 'save');
      assert.equal(run.eventCount, 2);
      assert.ok((await coordinator.completion(uri, 2, 3, signal))?.valid());
      const api = coordinator['registry'].runtimes.get(project.id)!
        .serverProject!.templates;
      api.complete = async () => {
        throw new Error('test failure');
      };
      assert.equal(await coordinator.completion(uri, 2, 3, signal), undefined);
      assert.equal(await coordinator.completion(uri, 1, 3, signal), undefined);
      assert.deepEqual(
        select('feature').map((row) => row.outcome),
        ['deferred', 'empty', 'failed', 'stale']
      );
      assert.equal(select('feature')[1]!.run, run.id);
      assert.equal(select('feature')[2]!.run, run.id);
    } finally {
      await coordinator.dispose();
    }
  });
});
