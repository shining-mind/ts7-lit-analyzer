import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {API} from 'typescript/async';
import type {LazyRegistrySession} from '@ts7-lit-analyzer/analyzer-core';
import {TemplateDocumentsCache} from '../dist/template/documents.js';
import {createFileSystemLayer} from 'typescript/fs';
import {
  connectToServer,
  ServerSynchronizationError,
} from '@ts7-lit-analyzer/analyzer-core/server';

const app = '/app/app.ts';
const component = '/lib/counter.ts';
const second = '/second/app.ts';
const loose = '/loose.ts';
const appConfig = '/app/tsconfig.json';

async function fixture(t: TestContext) {
  const sources = new Map([
    [
      appConfig,
      JSON.stringify({files: ['app.ts'], references: [{path: '../lib'}]}),
    ],
    [
      '/lib/tsconfig.json',
      JSON.stringify({
        compilerOptions: {composite: true},
        files: ['counter.ts'],
      }),
    ],
    [
      '/second/tsconfig.json',
      JSON.stringify({files: ['app.ts', '../app/app.ts']}),
    ],
    [app, "import '../lib/counter.js'; import 'widget';"],
    [
      component,
      "export class Counter extends HTMLElement { count=1; }\ncustomElements.define('x-counter',Counter);",
    ],
    [
      '/app/node_modules/widget/index.d.ts',
      "export declare class Widget extends HTMLElement { value: string; } declare global {interface HTMLElementTagNameMap {'x-widget': Widget}}",
    ],
    [
      second,
      "class Second extends HTMLElement {} customElements.define('x-second',Second);",
    ],
    [loose, 'export const x=1;'],
  ]);
  // Substitute the transport and snapshot acquisition while using real TS7 programs.
  // The integration probe exercises the real pipe and server.
  const api = new API<true>({cwd: '/', runExternalCode: false});
  const acquire = () =>
    api.createSnapshot({
      fileSystem: createFileSystemLayer([...sources]),
      openProjects: [appConfig, '/second/tsconfig.json', '/lib/tsconfig.json'],
      openFiles: [app, component, second, loose].filter((file) =>
        sources.has(file)
      ),
      ensurePrograms: true,
    });
  const reads = t.mock.method(api, 'getCurrentLanguageServerSnapshot', acquire);
  const close = t.mock.method(api, 'close');
  const open = t.mock.method(API, 'fromLSPConnection', async () => api);
  const connection = await connectToServer('test-pipe');
  open.mock.restore();
  assert.equal(reads.mock.callCount(), 0);
  t.after(() => connection.dispose());
  return {api, connection, sources, reads, close, acquire};
}

test('mapped syntax selects only matching named declarations without adopting sources', async (t) => {
  const {connection, api, sources, reads} = await fixture(t);
  const fileName = '/app/node_modules/widget/index.d.ts';
  const emitted =
    '/** @fires done */\nexport declare class Widget { value: string; get flag(): boolean; run(): void; }';
  sources.set(fileName, emitted);
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const view = project.current();
  const inputs = project.inputs();
  const snapshots = reads.mock.callCount();
  const path = '/lib/author.ts';
  const text =
    "/** @fires done */\r\n@customElement('x-widget') export class Widget { @property() value = '😀'; get flag() {return true;} async run() {} }";
  function span(part: string) {
    const start = emitted.indexOf(part);
    assert.ok(start >= 0);
    return {start, end: start + part.length};
  }

  const targets = [
    ['Widget', emitted.slice(emitted.indexOf('export'))],
    ['value', 'value: string;'],
    ['flag', 'get flag(): boolean;'],
    ['run', 'run(): void;'],
    ['done', '@fires done '],
  ].map(([name, part]) => ({
    fileName,
    identifierRange: span(name),
    range: span(part),
    originalOffset: text.indexOf(name),
  }));
  const call = t.mock.method(api, 'createSourceFile');
  const locations = await project.verifyLocations(path, text, targets);
  assert.equal(call.mock.callCount(), 1);
  assert.deepEqual(
    locations.map(
      (location) =>
        location &&
        text.slice(location.identifierRange.start, location.identifierRange.end)
    ),
    ['Widget', 'value', 'flag', 'run', 'done']
  );
  assert.deepEqual(
    locations
      .slice(0, 4)
      .map(
        (location) =>
          location && text.slice(location.range.start, location.range.end)
      ),
    [
      text.slice(text.indexOf('@customElement')),
      "@property() value = '😀';",
      'get flag() {return true;}',
      'async run() {}',
    ]
  );
  assert.equal(project.current(), view);
  assert.deepEqual(project.inputs(), inputs);
  assert.equal(await project.sourceText(path), undefined);
  assert.equal(reads.mock.callCount(), snapshots);
  for (const changed of [
    text.replace('Widget', 'Drawer'),
    text.replace("value = '😀';", 'value() {}'),
    text.replace("value = '😀';", '// value'),
    text.replace('value', 'other'),
    text + ' class Widget {}',
  ]) {
    assert.deepEqual(
      await project.verifyLocations(path, changed, [targets[1]]),
      [undefined]
    );
  }

  assert.deepEqual(
    await project.verifyLocations(path, text.replace('fires', 'event'), [
      targets[4],
    ]),
    [undefined]
  );
});

test('syntax leases drain on cancellation and disposal and survive a failed parse', async (t) => {
  const {connection, api} = await fixture(t);
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const create = api.createSourceFile.bind(api);
  let onParse = () => {};
  let released = 0;
  t.mock.method(api, 'createSourceFile', async (file: string, text: string) => {
    const lease = await create(file, text);
    const dispose = lease.dispose.bind(lease);
    lease.dispose = async () => {
      released++;
      await dispose();
    };
    onParse();
    return lease;
  });
  const check = (signal?: AbortSignal) =>
    project.verifyLocations('/widget.ts', 'class Widget {}', [], signal);
  const controller = new AbortController();
  onParse = () => controller.abort();
  await assert.rejects(check(controller.signal), {name: 'AbortError'});
  assert.equal(released, 1);
  // Reject before a lease is acquired.
  t.mock.method(
    api,
    'createSourceFile',
    async () => {
      throw new Error('parse failed');
    },
    {times: 1}
  );
  await assert.rejects(check(), /parse failed/);
  let disposed: Promise<void> | undefined;
  onParse = () => {
    disposed = project.dispose();
  };
  await assert.rejects(check(), /superseded|disposed/);
  await disposed;
  assert.equal(released, 2);
});

test('server scopes adopt the selected project, its references and imported declarations', async (t) => {
  const {connection, sources, close} = await fixture(t);
  const a = await connection.defaultProject(app);
  const b = await connection.defaultProject(second);
  const inferred = await connection.defaultProject(loose);
  assert.equal(a?.configFileName, appConfig);
  assert.ok(b && inferred);
  assert.equal(inferred.configFileName, undefined);
  await assert.rejects(
    connection.openProject(a, [app, second]),
    /association changed/
  );
  const one = await connection.openProject(a, [app]);
  const two = await connection.openProject(b, [second]);
  const view = one.current();
  assert.ok(view);
  assert.ok(view.byTagName('x-counter'));
  assert.equal(await one.sourceText(component), sources.get(component));
  assert.equal(await one.sourceText(second), undefined);
  await assert.rejects(
    one.templates.analyzeFiles([app, component]),
    /scope|project source/i
  );
  assert.equal(one.current(), view);
  assert.equal(one.templates.current(), undefined);
  const first = await one.templates.analyzeFile(app);
  const repeated = await one.templates.analyzeFile(app);
  assert.equal(repeated.generation, first.generation);
  assert.ok(view.byTagName('x-widget'));
  assert.ok(!view.byTagName('x-second'));
  assert.ok(two.current()?.byTagName('x-second'));
  await assert.rejects(
    one.templates.analyzeFile('/app/node_modules/widget/index.d.ts'),
    /dependency/i
  );
  await Promise.all([one.dispose(), one.dispose()]);
  await assert.rejects(one.sourceText(component), /inactive/);
  assert.equal(close.mock.callCount(), 0);
  assert.equal(
    two.current()?.project.id,
    (await two.templates.analyzeFile(second)).projectId
  );
  sources.set(app, 'export {};');
  const replacement = await connection.openProject(a, [app]);
  assert.ok(!replacement.current()?.byTagName('x-widget'));
  await Promise.all([connection.dispose(), connection.dispose()]);
  assert.equal(close.mock.callCount(), 1);
  assert.equal(replacement.current(), undefined);
  await assert.rejects(two.templates.analyzeFile(second), /disposed/);
});

test('connection identity survives repeated native IDs and cancelled preparation releases the candidate', async (t) => {
  const first = await fixture(t);
  const next = await fixture(t);
  const association = await first.connection.defaultProject(app);
  const current = await next.connection.defaultProject(app);
  assert.ok(association && current);
  assert.notEqual(current.id, association.id);
  await assert.rejects(
    next.connection.openProject(association, [app]),
    /association changed/
  );
  const controller = new AbortController();
  const candidate = await next.acquire();
  const dispose = t.mock.method(candidate, 'dispose');
  next.reads.mock.mockImplementationOnce(async () => {
    controller.abort();
    return candidate;
  });
  await assert.rejects(
    next.connection.openProject(current, [app], controller.signal),
    {name: 'AbortError'}
  );
  assert.equal(dispose.mock.callCount(), 1);
  assert.ok((await next.connection.openProject(current, [app])).current());
});

test('a disconnected pipe closes its client to unblock a pending native read', async (t) => {
  const request = Promise.withResolvers<never>();
  const close = t.mock.fn(async () => {
    request.reject(new Error('disconnected'));
  });
  const open = t.mock.method(API, 'fromLSPConnection', async () => ({
    getCurrentLanguageServerSnapshot: () => request.promise,
    close,
  }));
  const connection = await connectToServer('test-pipe');
  open.mock.restore();
  const rejected = assert.rejects(
    connection.defaultProject(app),
    /disconnected/
  );
  const cleanup = connection.dispose({disconnected: true});
  assert.equal(close.mock.callCount(), 1);
  await Promise.all([cleanup, rejected, connection.dispose()]);
  assert.equal(close.mock.callCount(), 1);
});

test('shutdown rejects a late routing result and drains its lease before closing', async (t) => {
  const {connection, acquire, reads, close} = await fixture(t);
  const release = Promise.withResolvers<void>();
  const candidate = await acquire();
  const dispose = t.mock.method(candidate, 'dispose');
  reads.mock.mockImplementationOnce(async () => {
    await release.promise;
    return candidate;
  });
  const pending = connection.defaultProject(app);
  const closing = connection.dispose();
  await assert.rejects(connection.defaultProject(second), /closing/);
  assert.equal(close.mock.callCount(), 0);
  release.resolve();
  await assert.rejects(pending, /closing/);
  await closing;
  assert.equal(dispose.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 1);
});

test('unavailable graph evidence remains incomplete without creating a substitute program', async (t) => {
  const {connection, sources, api} = await fixture(t);
  const a = await connection.defaultProject(app);
  assert.ok(a);
  sources.set(app, "import './not-built.js';");
  const snapshots = t.mock.method(api, 'createSnapshot');
  const resolver = t.mock.method(api, 'createModuleResolver');
  const project = await connection.openProject(a, [app]);
  assert.ok(
    project
      .current()
      ?.issues.some((issue) => issue.code === 'unresolved-module')
  );
  assert.equal(snapshots.mock.callCount(), 1);
  assert.equal(resolver.mock.callCount(), 0);
  assert.deepEqual((await project.templates.analyzeFile(app)).diagnostics, []);
});

test('project eviction drains a pending template read before releasing its canonical program', async (t) => {
  const {connection, acquire, reads} = await fixture(t);
  const a = await connection.defaultProject(app);
  assert.ok(a);
  const candidate = await acquire();
  const dispose = t.mock.method(candidate, 'dispose');
  reads.mock.mockImplementationOnce(async () => candidate);
  const project = await connection.openProject(a, [app]);
  const server = await candidate.getDefaultProjectForFile(app);
  assert.ok(server);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const getSourceFile = server.program.getSourceFile.bind(server.program);
  t.mock.method(server.program, 'getSourceFile', async (file: string) => {
    entered.resolve();
    await resume.promise;
    return getSourceFile(file);
  });
  const result = project.templates.analyzeFile(app);
  await Promise.race([
    entered.promise,
    result.then(() => assert.fail('expected a source read')),
  ]);
  const closing = project.dispose();
  try {
    assert.equal(project.current(), undefined);
    assert.equal(dispose.mock.callCount(), 0);
  } finally {
    resume.resolve();
  }
  await assert.rejects(result, /disposed|superseded|inactive/);
  await closing;
  assert.equal(dispose.mock.callCount(), 1);
  const fresh = await connection.openProject(a, [app]);
  assert.ok(fresh.current()?.byTagName('x-counter'));
});

test('an inferred document is scoped to the program selected by TS7', async (t) => {
  const {connection} = await fixture(t);
  const association = await connection.defaultProject(loose);
  assert.ok(association);
  const project = await connection.openProject(association, [loose]);
  assert.equal(project.current()?.project.configFileName, undefined);
  assert.equal((await project.templates.analyzeFile(loose)).fileName, loose);
});

test('a server connection requires only a pipe and can close without opening a project', async (t) => {
  const close = t.mock.fn(async () => {});
  const open = t.mock.method(API, 'fromLSPConnection', async () => ({close}));
  await assert.rejects(connectToServer(' '), /pipe is required/);
  assert.equal(open.mock.callCount(), 0);
  const connection = await connectToServer('test-pipe');
  assert.equal(open.mock.callCount(), 1);
  await connection.dispose();
  assert.equal(close.mock.callCount(), 1);
});

for (const [failure, lookup] of [
  ['missing', undefined],
  [
    'throwing',
    async () => {
      throw new Error('unsupported request');
    },
  ],
  ['empty', async () => undefined],
  ['malformed', async () => ({id: 42, currentDirectory: '/app'})],
] as const) {
  test(`server lookup releases its snapshot when the project response is ${failure}`, async (t) => {
    const dispose = t.mock.fn(async () => {});
    const close = t.mock.fn(async () => {});
    const queried: string[] = [];
    t.mock.method(API, 'fromLSPConnection', async () => ({
      async getCurrentLanguageServerSnapshot() {
        return {
          dispose,
          getDefaultProjectForFile:
            lookup &&
            ((file: string) => {
              queried.push(file);
              return lookup();
            }),
        };
      },
      close,
    }));

    const connection = await connectToServer('test-pipe');
    try {
      if (failure === 'empty') {
        assert.equal(await connection.defaultProject(app), undefined);
      } else {
        await assert.rejects(connection.defaultProject(app));
      }
      assert.equal(close.mock.callCount(), 0);
    } finally {
      await connection.dispose();
    }

    assert.deepEqual(queried, lookup ? [app] : []);
    assert.equal(dispose.mock.callCount(), 1);
    assert.equal(close.mock.callCount(), 1);
  });
}

test('cold opens and refreshes reject lag before graph work and verify late contributors before commit', async (t) => {
  const {connection, acquire, reads, sources} = await fixture(t);
  const association = (await connection.defaultProject(app))!;
  const expected = new Map([
    [app, '\uFEFF' + sources.get(app)!],
    [component, sources.get(component)!],
    [second, 'unrelated'],
  ]);
  async function candidate() {
    const snapshot = await acquire();
    reads.mock.mockImplementationOnce(async () => snapshot);
    const program = (await snapshot.getDefaultProjectForFile(app))!.program;
    const resolution = t.mock.method(program, 'getResolvedModule');
    const dispose = t.mock.method(snapshot, 'dispose');
    return {program, resolution, dispose};
  }
  const lagging = new Map([[app, 'older']]);
  const cold = await candidate();
  await assert.rejects(
    connection.openProject(association, [app], undefined, {expected: lagging}),
    /synchronized/
  );
  assert.equal(cold.resolution.mock.callCount(), 0);
  assert.equal(cold.dispose.mock.callCount(), 1);
  const project = await connection.openProject(association, [app], undefined, {
    expected,
  });
  const previous = project.current();
  const early = await candidate();
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {expected: lagging}),
    /synchronized/
  );
  assert.equal(early.resolution.mock.callCount(), 0);
  assert.equal(early.dispose.mock.callCount(), 1);
  assert.equal(project.current(), previous);

  const late = await candidate();
  const source = late.program.getSourceFile.bind(late.program);
  let discovered = false;
  t.mock.method(late.program, 'getSourceFile', async (file: string) => {
    if (file === component && !discovered) {
      discovered = true;
      return undefined;
    }
    return source(file);
  });
  const stale = new Map(expected).set(component, 'new overlay');
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {expected: stale}),
    /synchronized/
  );
  assert.ok(late.resolution.mock.callCount() > 0);
  assert.equal(late.dispose.mock.callCount(), 1);
  assert.equal(project.current(), previous);
  await connection.refreshProject(project, [app], undefined, {expected});
  assert.ok(project.current()!.generation > previous!.generation);
});

for (const missing of [
  component,
  '/lib/base.ts',
  '/app/globals.ts',
  '/app/barrel.ts',
]) {
  test(`refresh preserves the committed scope when a tracked contributor disappears: ${missing}`, async (t) => {
    const {connection, acquire, reads, sources} = await fixture(t);
    const extra = '/app/extra.ts';
    sources.set(extra, 'export {};');
    sources.set(
      appConfig,
      JSON.stringify({
        files: ['app.ts', 'extra.ts'],
        references: [{path: '../lib'}],
      })
    );
    sources.set(
      '/lib/tsconfig.json',
      JSON.stringify({
        compilerOptions: {composite: true},
        files: ['counter.ts', 'base.ts'],
      })
    );
    sources.set(
      '/lib/base.ts',
      'export class Base extends HTMLElement { count=1; }'
    );
    sources.set(
      component,
      "import {Base} from './base.js'; export class Counter extends Base {} customElements.define('x-counter',Counter);"
    );
    sources.set(
      '/app/globals.ts',
      'export {}; declare global { interface HTMLElement { customFlag: boolean } }'
    );
    const barrel = '/app/barrel.ts';
    if (missing === barrel) {
      sources.set(barrel, "export * from '../lib/counter.js';");
      sources.set(app, "import './barrel.js';");
    } else {
      sources.set(app, sources.get(app)! + "import './globals.js';");
    }
    const association = (await connection.defaultProject(app))!;
    const project = await connection.openProject(association, [app]);
    const before = project.current()!;
    const generation = before.generation;
    assert.ok(before.byTagName('x-counter'));
    // Losing an untracked barrel must still protect its tracked transitive target.
    const tracked = missing === barrel ? component : missing;
    const text = sources.get(tracked)!;
    assert.equal(await project.sourceText(tracked), text);
    const expected = new Map([
      [app, sources.get(app)!],
      [extra, sources.get(extra)!],
      [tracked, text],
      [second, 'unrelated'],
    ]);

    const removed = sources.get(missing)!;
    sources.delete(missing);
    const candidate = await acquire();
    reads.mock.mockImplementationOnce(async () => candidate);
    const dispose = t.mock.method(candidate, 'dispose');
    const refresh = () =>
      connection.refreshProject(project, [app, extra], undefined, {expected});
    await assert.rejects(refresh(), ServerSynchronizationError);
    assert.equal(dispose.mock.callCount(), 1);
    assert.equal(project.current(), before);
    assert.equal(project.current()!.generation, generation);
    assert.equal(await project.sourceText(tracked), text);
    await assert.rejects(project.templates.analyzeFile(extra), /scope/);

    sources.set(missing, removed);
    await refresh();
    assert.ok(project.current()!.generation > generation);
    assert.ok(project.current()!.byTagName('x-counter'));
    assert.equal((await project.templates.analyzeFile(extra)).fileName, extra);
    assert.equal(dispose.mock.callCount(), 1);
  });
}

test('a newly matched root cannot be excluded by a lagging canonical program', async (t) => {
  const {api, connection, sources, acquire, reads} = await fixture(t);
  sources.set(appConfig, JSON.stringify({include: ['*.ts']}));
  const association = (await connection.defaultProject(app))!;
  const project = await connection.openProject(association, [app]);
  const prior = project.inputs();
  const stale = await acquire();
  const dispose = t.mock.method(stale, 'dispose');
  const added = '/app/new-registration.ts';
  const text = 'interface Window { ready: boolean }';
  sources.set(added, text);
  const parse = t.mock.method(api, 'parseConfigFile', async (file: string) => {
    assert.equal(file, appConfig);
    const snapshot = await acquire();
    try {
      return (await snapshot.getDefaultProjectForFile(app))!.parsedCommandLine;
    } finally {
      await snapshot.dispose();
    }
  });
  const options = {
    expected: new Map([[added, text]]),
    verifyRoots: new Set([added]),
  };
  reads.mock.mockImplementationOnce(async () => stale);
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, options),
    ServerSynchronizationError
  );
  assert.equal(dispose.mock.callCount(), 1);
  assert.equal(project.inputs(), prior);

  await connection.refreshProject(project, [app], undefined, options);
  assert.equal(await project.sourceText(added), text);
  assert.equal(parse.mock.callCount(), 1);

  await connection.refreshProject(project, [app], undefined, {
    expected: new Map([[second, sources.get(second)!]]),
    verifyRoots: new Set([second]),
  });
  assert.equal(parse.mock.callCount(), 2);
  assert.equal(await project.sourceText(second), undefined);
});

test('a tracked global root cannot silently disappear from an unchanged include pattern', async (t) => {
  const {connection, sources} = await fixture(t);
  const global = '/app/augment.d.ts';
  const text = 'interface HTMLElement { customFlag: boolean }';
  sources.set(global, text);
  sources.set(appConfig, JSON.stringify({include: ['*.ts']}));
  const association = (await connection.defaultProject(app))!;
  const project = await connection.openProject(association, [app]);
  const before = project.current();
  assert.equal(await project.sourceText(global), text);
  const expected = new Map([[global, text]]);
  sources.delete(global);
  sources.set(
    appConfig,
    JSON.stringify({
      include: ['*.ts'],
      compilerOptions: {strict: true},
    })
  );
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {expected}),
    ServerSynchronizationError
  );
  assert.equal(project.current(), before);

  sources.set(global, text);
  sources.set(appConfig, JSON.stringify({files: ['app.ts']}));
  await connection.refreshProject(project, [app], undefined, {expected});
  assert.equal(await project.sourceText(global), undefined);
});

test('removing the last import allows a tracked file to leave the project', async (t) => {
  const {connection, sources} = await fixture(t);
  const association = (await connection.defaultProject(app))!;
  const project = await connection.openProject(association, [app]);
  assert.ok(project.current()!.byTagName('x-counter'));
  sources.set(app, "import 'widget'; import 'unrelated-missing';");
  await connection.refreshProject(project, [app], undefined, {
    expected: new Map([
      [app, sources.get(app)!],
      [component, sources.get(component)!],
    ]),
  });
  assert.equal(await project.sourceText(component), undefined);
  assert.equal(project.current()!.byTagName('x-counter'), undefined);
});

test('one project refreshes referenced sources while an independent registry stays on its own lease', async (t) => {
  const {connection, sources, close} = await fixture(t);
  sources.set(
    '/app/local.ts',
    "export class Local extends HTMLElement { ok=true; } customElements.define('x-local', Local);"
  );
  sources.set(app, sources.get(app)! + "import './local.js';");
  const association = (await connection.defaultProject(app))!;
  const first = await connection.openProject(association, [app]);
  const independent = await connection.openProject(association, [app]);
  const original = first.current()!;
  const other = independent.current()!;
  assert.notEqual(original.project.id, other.project.id);
  const old = original.byTagName('x-counter');
  assert.ok(old);
  sources.set(
    component,
    sources.get(component)!.replace('count=1', "count='value'")
  );
  await connection.refreshProject(first, [app], undefined, {
    expected: new Map([[component, sources.get(component)!]]),
  });
  const updated = first.current()!;
  assert.equal(updated.project.id, original.project.id);
  assert.notEqual(updated.snapshotId, original.snapshotId);
  assert.equal(updated.byTagName('x-local'), original.byTagName('x-local'));
  assert.notEqual(updated.byTagName('x-counter'), old);
  assert.equal(await first.sourceText(component), sources.get(component));
  assert.equal(independent.current(), other);
  assert.notEqual(
    await independent.sourceText(component),
    sources.get(component)
  );
  const fresh = await connection.openProject(association, [app]);
  function normalize(view: typeof original) {
    return JSON.parse(
      JSON.stringify([view.components(), view.issues], (key, value) =>
        value === view.project.id || key === 'snapshotId' ? undefined : value
      )
    );
  }
  assert.deepEqual(normalize(updated), normalize(fresh.current()!));
  const foreign = await fixture(t);
  await assert.rejects(
    foreign.connection.refreshProject(first, [app]),
    /different connection/
  );
  await first.dispose();
  await assert.rejects(connection.refreshProject(first, [app]), /inactive/);
  assert.equal(close.mock.callCount(), 0);
  await connection.refreshProject(independent, [app]);
  assert.equal(await independent.sourceText(component), sources.get(component));
});

test('readers retain the old program until stale work exits and cancellation cannot undo commit', async (t) => {
  const {connection, acquire, reads, sources} = await fixture(t);
  const owner = (await connection.defaultProject(app))!;
  async function lease() {
    const snapshot = await acquire();
    const retire = t.mock.method(snapshot, 'dispose');
    reads.mock.mockImplementationOnce(async () => snapshot);
    return {snapshot, retire};
  }
  const initial = await lease();
  const project = await connection.openProject(owner, [app]);
  const old = project.current()!;
  const program = (await initial.snapshot.getDefaultProjectForFile(app))!
    .program;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const source = program.getSourceFile.bind(program);
  const hold = t.mock.method(program, 'getSourceFile');
  // The first read validates the scope on the mutation queue. Pause the following template read.
  hold.mock.mockImplementationOnce(async (file: string) => {
    entered.resolve();
    await resume.promise;
    return source(file);
  }, 1);
  const reading = project.templates.analyzeFile(app);
  await Promise.race([
    entered.promise,
    reading.then(() => assert.fail('expected a reader')),
  ]);
  sources.set(app, sources.get(app)! + '\nexport {};');
  const second = await lease();
  try {
    await connection.refreshProject(project, [app]);
    assert.notEqual(project.current(), old);
    assert.equal(initial.retire.mock.callCount(), 0);
    assert.equal(await project.sourceText(app), sources.get(app));
  } finally {
    resume.resolve();
  }
  await assert.rejects(reading, /superseded|stale|current/);
  assert.equal(project.templates.current(), undefined);
  assert.equal(initial.retire.mock.callCount(), 1);
  const previous = project.current();
  const rejected = await lease();
  const controller = new AbortController();
  const candidate = (await rejected.snapshot.getDefaultProjectForFile(app))!
    .program;
  const resolveModule = candidate.getResolvedModule.bind(candidate);
  t.mock.method(
    candidate,
    'getResolvedModule',
    (...args: Parameters<typeof resolveModule>) => {
      assert.equal(project.current(), previous);
      controller.abort();
      return resolveModule(...args);
    }
  );
  await assert.rejects(
    connection.refreshProject(project, [app], controller.signal),
    {name: 'AbortError'}
  );
  assert.equal(project.current(), previous);
  assert.equal(rejected.retire.mock.callCount(), 1);

  const late = new AbortController();
  const third = await lease();
  const dispose = second.snapshot.dispose.bind(second.snapshot);
  const retiring = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  t.mock.method(second.snapshot, 'dispose', async () => {
    retiring.resolve();
    await release.promise;
    await dispose();
  });
  const pending = connection.refreshProject(project, [app], late.signal);
  await Promise.race([
    retiring.promise,
    pending.then(() => assert.fail('expected retirement')),
  ]);
  try {
    late.abort();
    assert.notEqual(project.current(), previous);
    assert.equal(await project.sourceText(app), sources.get(app));
  } finally {
    release.resolve();
  }
  await pending;
  assert.equal(second.retire.mock.callCount(), 1);
  await Promise.all([project.dispose(), project.dispose()]);
  assert.equal(third.retire.mock.callCount(), 1);
});

test('import coverage commits with each server view and remains independent across owners', async (t) => {
  const {connection, sources} = await fixture(t);
  const extra = '/app/extra.ts';
  sources.set(extra, "import './missing.js';");
  sources.set(
    appConfig,
    JSON.stringify({
      files: ['app.ts', 'extra.ts'],
      references: [{path: '../lib'}],
    })
  );
  const association = (await connection.defaultProject(app))!;
  const first = await connection.openProject(association, [app, extra]);
  const second = await connection.openProject(association, [app]);
  const original = first.current()!;
  const independent = second.current()!;
  assert.ok(original.observedImporters?.includes(extra));
  assert.ok(Object.isFrozen(original.observedImporters));
  assert.equal(
    original.issues.some((issue) => issue.fileName === extra),
    true
  );
  assert.equal(independent.observedImporters?.includes(extra), false);
  assert.ok(second.inputs()?.sources.includes(extra));

  await first.templates.analyzeFiles([app, extra]);
  const accepted = first.current()!;
  assert.equal(accepted.observedImporters, original.observedImporters);
  await assert.rejects(
    connection.refreshProject(first, [app], undefined, {
      expected: new Map([[app, 'stale']]),
    }),
    ServerSynchronizationError
  );
  assert.equal(first.current(), accepted);

  await connection.refreshProject(first, [app]);
  const next = first.current()!;
  assert.equal(next.observedImporters?.includes(extra), false);
  assert.equal(
    next.issues.some((issue) => issue.fileName === extra),
    false
  );
  assert.equal(next.byTagName('x-counter'), accepted.byTagName('x-counter'));
  assert.ok(original.observedImporters?.includes(extra));
  assert.equal(second.current(), independent);
  await first.dispose();
  assert.equal(second.current(), independent);
});

test('resident refresh commits the current logging level with the program', async (t) => {
  const {connection, acquire, reads} = await fixture(t);
  const association = (await connection.defaultProject(app))!;
  const project = await connection.openProject(association, [app]);
  const initial = project.current()!;
  assert.equal(initial.moduleResolutionFallbackCount, undefined);

  await connection.refreshProject(project, [app], undefined, {
    collectTiming: true,
  });
  const verbose = project.current()!;
  assert.equal(typeof verbose.moduleResolutionFallbackCount, 'number');
  assert.equal(verbose.project.id, initial.project.id);
  assert.equal(verbose.byTagName('x-counter'), initial.byTagName('x-counter'));

  const candidate = await acquire();
  reads.mock.mockImplementationOnce(async () => candidate);
  const program = (await candidate.getDefaultProjectForFile(app))!.program;
  const resolveModule = program.getResolvedModule.bind(program);
  let current = true;
  t.mock.method(
    program,
    'getResolvedModule',
    (...args: Parameters<typeof resolveModule>) => {
      current = false;
      return resolveModule(...args);
    }
  );
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {
      collectTiming: false,
      isCurrent: () => current,
    }),
    {name: 'AbortError'}
  );
  assert.equal(project.current(), verbose);

  await connection.refreshProject(project, [app]);
  assert.equal(
    project.current()!.moduleResolutionFallbackCount,
    verbose.moduleResolutionFallbackCount
  );

  await connection.refreshProject(project, [app], undefined, {
    collectTiming: false,
  });
  const normal = project.current()!;
  assert.equal(normal.moduleResolutionFallbackCount, undefined);
  assert.equal(normal.project.id, initial.project.id);
  assert.equal(normal.byTagName('x-counter'), initial.byTagName('x-counter'));
});

for (const operation of ['batch', 'completion']) {
  test(`a queued ${operation} cannot adopt a competing enrichment of all its requested components`, async (t) => {
    const {connection, sources} = await fixture(t);
    sources.set(
      '/app/node_modules/lit-html/package.json',
      '{"name":"lit-html","types":"index.d.ts"}'
    );
    sources.set(
      '/app/node_modules/lit-html/index.d.ts',
      'export declare function html(strings: TemplateStringsArray, ...values: unknown[]): unknown;'
    );
    const source =
      sources.get(app)! +
      "import {html} from 'lit-html';" +
      (operation === 'batch'
        ? "html`<x-counter .count=${'bad'}></x-counter>`;"
        : 'html`<x-counter . ></x-counter>`;');
    sources.set(app, source);
    const position = source.indexOf(' .') + 2;
    const {signal} = new AbortController();
    const association = await connection.defaultProject(app);
    assert.ok(association);
    const project = await connection.openProject(association, [app]);
    const initial = project.current()!;
    const registry = Reflect.get(
      project.templates,
      'registry'
    ) as LazyRegistrySession;
    const enrich = registry.enrich.bind(registry);
    const previous =
      operation === 'completion'
        ? await project.templates.analyzeFile(app)
        : undefined;
    const publish = t.mock.method(TemplateDocumentsCache.prototype, 'publish');
    const intercepted = t.mock.method(
      registry,
      'enrich',
      async (...args: Parameters<typeof enrich>) => {
        const [ids, options] = args;
        assert.equal(options?.signal, signal);
        assert.deepEqual(ids, [
          initial.byTagName('x-counter')!.declarationEvidence.id,
        ]);
        // Queue both operations before the first can commit the very same IDs.
        const competing = enrich(ids);
        const original = enrich(...args);
        await competing;
        return original;
      },
      {times: 1}
    );

    const request =
      operation === 'batch'
        ? project.templates.analyzeFiles([app], {signal})
        : project.templates.completeProperties(app, position, {signal});
    await assert.rejects(request, /superseded/);
    assert.equal(intercepted.mock.callCount(), 1);
    assert.equal(project.current()!.generation, initial.generation + 1);
    assert.equal(project.templates.current(), previous);
    assert.equal(publish.mock.callCount(), 0);
    if (operation === 'completion') {
      const items = await project.templates.completeProperties(app, position);
      assert.ok(items.some(({name}) => name === 'count'));
      assert.equal(publish.mock.callCount(), 1);
      return;
    }

    const [result] = await project.templates.analyzeFiles([app]);
    assert.equal(result.generation, project.current()!.generation);
    assert.equal(result.diagnostics[0].source, 'no-incompatible-type-binding');
    assert.equal(project.templates.current(), result);
    assert.equal(publish.mock.callCount(), 1);
  });
}

test('committed input evidence covers unselected files and survives rejected external updates', async (t) => {
  const {connection, sources, reads} = await fixture(t);
  const global = '/app/global.d.ts';
  sources.set(global, 'interface Window { statusFlag: boolean }');
  sources.set(
    appConfig,
    JSON.stringify({include: ['*.ts'], references: [{path: '../lib'}]})
  );
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const prior = project.inputs()!;
  assert.equal(prior.configFileName, appConfig);
  assert.ok(prior.sources.includes(component));
  assert.ok(prior.sources.includes('/app/node_modules/widget/index.d.ts'));
  assert.ok(prior.roots.includes(global));
  assert.ok(prior.references.some((path) => path.startsWith('/lib')));
  assert.ok(!prior.sources.includes(second));
  assert.ok(Object.isFrozen(prior.sources));
  const absent = new Set([global]);
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {absent}),
    ServerSynchronizationError
  );
  assert.equal(project.inputs(), prior);
  const signal = AbortSignal.abort();
  await assert.rejects(connection.refreshProject(project, [app], signal), {
    name: 'AbortError',
  });
  assert.equal(project.inputs(), prior);
  sources.delete(global);
  const [initial, base] = reads.mock.calls.at(-1)!.arguments;
  assert.equal(initial, undefined);
  assert.ok(base);
  const native = base
    .getProjects()
    .find((project) => project.configFileName === appConfig);
  assert.ok(native);
  const id = native.id;
  await connection.refreshProject(project, [app], undefined, {
    absent,
    ensureProgram: true,
  });
  assert.deepEqual(reads.mock.calls.at(-1)!.arguments[0], {
    ensurePrograms: [id],
  });
  assert.ok(!project.inputs()?.sources.includes(global));
  assert.notEqual(project.inputs(), prior);
  sources.set(global, 'interface Window { statusFlag: string }');
  await connection.refreshProject(project, [app], undefined, {
    expected: new Map([[global, '\uFEFF' + sources.get(global)!]]),
  });
  assert.ok(project.inputs()?.sources.includes(global));
  await project.dispose();
  assert.equal(project.inputs(), undefined);
  const inferred = await connection.defaultProject(loose);
  assert.ok(inferred);
  assert.equal(
    (await connection.openProject(inferred, [loose])).inputs()?.configFileName,
    undefined
  );
});

test('extended configuration evidence and source expectations share the candidate lease', async (t) => {
  const {connection, sources} = await fixture(t);
  const base = '/app/shared.json';
  sources.set(base, '{"compilerOptions":{"strict":true}}');
  sources.set(
    appConfig,
    JSON.stringify({extends: './shared.json', files: ['app.ts']})
  );
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const session = await connection.openProject(association, [app]);
  const prior = session.inputs();
  assert.ok(prior?.extendedConfigs.includes(base));
  const text = '{"compilerOptions":{"strict":false}}';
  const expected = new Map([[base, text]]);
  await assert.rejects(
    connection.refreshProject(session, [app], undefined, {expected}),
    ServerSynchronizationError
  );
  assert.equal(session.inputs(), prior);
  sources.set(base, text);
  await connection.refreshProject(session, [app], undefined, {expected});
  assert.notEqual(session.inputs(), prior);
  await assert.rejects(
    connection.refreshProject(session, [app], undefined, {
      async inspectInputs(inputs) {
        assert.ok(inputs.sources.includes(app));
        return new Map([[component, 'newer dependency']]);
      },
    }),
    ServerSynchronizationError
  );
});
