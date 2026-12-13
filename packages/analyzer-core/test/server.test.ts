import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {API} from 'typescript/async';
import {createFileSystemLayer} from 'typescript/fs';
import {connectToServer} from '@ts7-lit-analyzer/analyzer-core/server';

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
      openFiles: [app, component, second, loose],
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
