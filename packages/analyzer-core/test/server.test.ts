import assert from 'node:assert/strict';
import {vi, test, type TestContext} from 'vitest';
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  realpath,
  rm,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {API} from 'typescript/async';
import type {LazyRegistrySession} from '@ts7-lit-analyzer/analyzer-core';
import {createSourceValidator} from '../dist/server/synchronization.js';
import {captureInputs} from '../dist/server/project.js';
import {ProfileVerification} from '../dist/server/profile-evidence.js';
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

const readSaved = ProfileVerification.prototype.readSaved;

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
  // Use the fixture filesystem for virtual projects and the real files for
  // tests that deliberately let saved configuration diverge from the SDK.

  vi.spyOn(ProfileVerification.prototype, 'readSaved').mockImplementation(
    async function (this: ProfileVerification, file: string) {
      if (
        file.startsWith('/app/') ||
        file.startsWith('/second/') ||
        file.startsWith('/lib/')
      ) {
        const text = this.expected.get(file) ?? sources.get(file);
        assert.ok(text !== undefined, file);
        return text;
      }
      return readSaved.call(this, file);
    }
  );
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
  const reads = vi
    .spyOn(api, 'getCurrentLanguageServerSnapshot')
    .mockImplementation(acquire);
  const close = vi.spyOn(api, 'close');
  const open = vi
    .spyOn(API, 'fromLSPConnection')
    .mockImplementation(async () => api);
  const connection = await connectToServer('test-pipe');
  open.mockRestore();
  assert.equal(reads.mock.calls.length, 0);
  t.onTestFinished(() => connection.dispose());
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
  const snapshots = reads.mock.calls.length;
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
  const call = vi.spyOn(api, 'createSourceFile');
  const locations = await project.verifyLocations(path, text, targets);
  assert.equal(call.mock.calls.length, 1);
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
  assert.equal(reads.mock.calls.length, snapshots);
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

test('mapped comments require exact blocks and unique tags on the same owner', async (t) => {
  const {connection, sources} = await fixture(t);
  const fileName = '/app/node_modules/widget/index.d.ts';
  const emitted = [
    '/**',
    ' * @event done - Alternate',
    ' * @fires done - Finished',
    ' */',
    'export declare class Widget {',
    '  /** @attr key */',
    '  value: string;',
    '  /** @attr data-mode */',
    "  'data-mode': string;",
    '}',
    '/**',
    ' * @slot list',
    ' * @slot list',
    ' */',
    'export declare class Duplicate {}',
  ].join('\n');
  sources.set(fileName, emitted);
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const path = '/lib/author.ts';
  const source = emitted
    .replaceAll('declare ', '')
    .replace('Alternate', 'Other 😀')
    .replaceAll('\n', '\r\n');
  function request(tag: string, name: string, current = source) {
    const start = emitted.indexOf(tag);
    const id = emitted.indexOf(name, start);
    const end = emitted.indexOf('*/', start);
    const opening = emitted.lastIndexOf('/**', start);
    const next = emitted.indexOf('@', start + 1);
    const originalOffset = current.lastIndexOf('/**', current.indexOf(tag));
    return {
      fileName,
      range: {start, end: next >= 0 && next < end ? next : end},
      identifierRange: {start: id, end: id + name.length},
      originalOffset,
      documentation: {
        generated: {start: opening, end: end + 2},
        originalEnd: current.indexOf('*/', originalOffset) + 2,
      },
    };
  }
  const fire = request('@fires', 'done');
  const event = request('@event', 'done');
  const attr = request('@attr', 'key');
  const locations = await project.verifyLocations(path, source, [
    fire,
    event,
    attr,
    request('@slot', 'list'),
    {...fire, originalOffset: fire.originalOffset + 1},
    {
      ...fire,
      documentation: {
        ...fire.documentation,
        originalEnd: fire.documentation.originalEnd - 1,
      },
    },
    {
      ...fire,
      documentation: {
        ...fire.documentation,
        generated: attr.documentation.generated,
      },
    },
  ]);
  assert.deepEqual(
    locations.map((location) => location?.identifierRange.start),
    [
      source.indexOf('done', source.indexOf('@fires')),
      source.indexOf('done', source.indexOf('@event')),
      source.indexOf('key'),
      undefined,
      undefined,
      undefined,
      undefined,
    ]
  );
  assert.equal(
    source.slice(locations[0]!.range.start, locations[0]!.range.end).trim(),
    '@fires done - Finished'
  );
  const unique = source.replace(' * @slot list\r\n', '');
  assert.deepEqual(
    await project.verifyLocations(path, unique, [
      request('@slot', 'list', unique),
    ]),
    [undefined]
  );
  for (const changed of [
    source.replace('Widget', 'Drawer'),
    source.replace('@fires done', '@fires sent'),
    source.replace('@event', '@fires'),
    source.replace('@fires', '@event'),
    source + ' class Widget {}',
  ]) {
    assert.deepEqual(await project.verifyLocations(path, changed, [fire]), [
      undefined,
    ]);
  }
  assert.deepEqual(
    await project.verifyLocations(path, source.replace('value:', 'other:'), [
      attr,
    ]),
    [undefined]
  );
  assert.deepEqual(
    await project.verifyLocations(
      path,
      source.replace('value: string;', "value: string; 'value': string;"),
      [attr]
    ),
    [undefined]
  );
  const literal = request('@attr data-mode', 'data-mode');
  const [quoted] = await project.verifyLocations(path, source, [literal]);
  assert.equal(quoted?.identifierRange.start, source.indexOf('data-mode'));
});

test('syntax leases drain on cancellation and disposal and survive a failed parse', async (t) => {
  const {connection, api} = await fixture(t);
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const create = api.createSourceFile.bind(api);
  let onParse = () => {};
  let released = 0;
  vi.spyOn(api, 'createSourceFile').mockImplementation(
    async (file: string, text: string) => {
      const lease = await create(file, text);
      const dispose = lease.dispose.bind(lease);
      lease.dispose = async () => {
        released++;
        await dispose();
      };
      onParse();
      return lease;
    }
  );
  const check = (signal?: AbortSignal) =>
    project.verifyLocations('/widget.ts', 'class Widget {}', [], signal);
  const controller = new AbortController();
  onParse = () => controller.abort();
  await assert.rejects(check(controller.signal), {name: 'AbortError'});
  assert.equal(released, 1);
  // Reject before a lease is acquired.
  vi.spyOn(api, 'createSourceFile').mockImplementationOnce(async () => {
    throw new Error('parse failed');
  });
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
  for (const expanded of [[app], [], [component, app]]) {
    await assert.rejects(
      one.templates.analyzeFiles([component], undefined, undefined, expanded),
      /scope|project source|initial consumers/i
    );
  }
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
  assert.equal(close.mock.calls.length, 0);
  assert.equal(
    two.current()?.project.id,
    (await two.templates.analyzeFile(second)).projectId
  );
  sources.set(app, 'export {};');
  const replacement = await connection.openProject(a, [app]);
  assert.ok(!replacement.current()?.byTagName('x-widget'));
  await Promise.all([connection.dispose(), connection.dispose()]);
  assert.equal(close.mock.calls.length, 1);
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
  const dispose = vi.spyOn(candidate, 'dispose');
  next.reads.mockImplementationOnce(async () => {
    controller.abort();
    return candidate;
  });
  await assert.rejects(
    next.connection.openProject(current, [app], controller.signal),
    {name: 'AbortError'}
  );
  assert.equal(dispose.mock.calls.length, 1);
  assert.ok((await next.connection.openProject(current, [app])).current());
});

// These failure cases deliberately return incomplete server clients.
const pipeFactory: {fromLSPConnection(...args: never[]): Promise<unknown>} =
  API;

test('a disconnected pipe closes its client to unblock a pending native read', async () => {
  const request = Promise.withResolvers<never>();
  const close = vi.fn(async () => {
    request.reject(new Error('disconnected'));
  });
  const open = vi
    .spyOn(pipeFactory, 'fromLSPConnection')
    .mockImplementation(async () => ({
      getCurrentLanguageServerSnapshot: () => request.promise,
      close,
    }));
  const connection = await connectToServer('test-pipe');
  open.mockRestore();
  const rejected = assert.rejects(
    connection.defaultProject(app),
    /disconnected/
  );
  const cleanup = connection.dispose({disconnected: true});
  assert.equal(close.mock.calls.length, 1);
  await Promise.all([cleanup, rejected, connection.dispose()]);
  assert.equal(close.mock.calls.length, 1);
});

test('shutdown rejects a late routing result and drains its lease before closing', async (t) => {
  const {connection, acquire, reads, close} = await fixture(t);
  const release = Promise.withResolvers<void>();
  const candidate = await acquire();
  const dispose = vi.spyOn(candidate, 'dispose');
  reads.mockImplementationOnce(async () => {
    await release.promise;
    return candidate;
  });
  const pending = connection.defaultProject(app);
  const closing = connection.dispose();
  await assert.rejects(connection.defaultProject(second), /closing/);
  assert.equal(close.mock.calls.length, 0);
  release.resolve();
  await assert.rejects(pending, /closing/);
  await closing;
  assert.equal(dispose.mock.calls.length, 1);
  assert.equal(close.mock.calls.length, 1);
});

test('unavailable graph evidence remains incomplete without creating a substitute program', async (t) => {
  const {connection, sources, api} = await fixture(t);
  const a = await connection.defaultProject(app);
  assert.ok(a);
  sources.set(app, "import './not-built.js';");
  const snapshots = vi.spyOn(api, 'createSnapshot');
  const resolver = vi.spyOn(api, 'createModuleResolver');
  const project = await connection.openProject(a, [app]);
  assert.ok(
    project
      .current()
      ?.issues.some((issue) => issue.code === 'unresolved-module')
  );
  assert.equal(snapshots.mock.calls.length, 1);
  assert.equal(resolver.mock.calls.length, 0);
  assert.deepEqual((await project.templates.analyzeFile(app)).diagnostics, []);
});

test('project eviction drains a pending template read before releasing its canonical program', async (t) => {
  const {connection, acquire, reads} = await fixture(t);
  const a = await connection.defaultProject(app);
  assert.ok(a);
  const candidate = await acquire();
  const dispose = vi.spyOn(candidate, 'dispose');
  reads.mockImplementationOnce(async () => candidate);
  const project = await connection.openProject(a, [app]);
  const server = await candidate.getDefaultProjectForFile(app);
  assert.ok(server);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const getSourceFile = server.program.getSourceFile.bind(server.program);
  vi.spyOn(server.program, 'getSourceFile').mockImplementation(async (file) => {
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
    assert.equal(dispose.mock.calls.length, 0);
  } finally {
    resume.resolve();
  }
  await assert.rejects(result, /disposed|superseded|inactive/);
  await closing;
  assert.equal(dispose.mock.calls.length, 1);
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

test('a server connection requires only a pipe and can close without opening a project', async () => {
  const close = vi.fn(async () => {});
  const open = vi
    .spyOn(pipeFactory, 'fromLSPConnection')
    .mockImplementation(async () => ({close}));
  await assert.rejects(connectToServer(' '), /pipe is required/);
  assert.equal(open.mock.calls.length, 0);
  const connection = await connectToServer('test-pipe');
  assert.equal(open.mock.calls.length, 1);
  await connection.dispose();
  assert.equal(close.mock.calls.length, 1);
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
  test(`server lookup releases its snapshot when the project response is ${failure}`, async () => {
    const dispose = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const queried: string[] = [];
    vi.spyOn(pipeFactory, 'fromLSPConnection').mockImplementation(async () => ({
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
      assert.equal(close.mock.calls.length, 0);
    } finally {
      await connection.dispose();
    }

    assert.deepEqual(queried, lookup ? [app] : []);
    assert.equal(dispose.mock.calls.length, 1);
    assert.equal(close.mock.calls.length, 1);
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
    reads.mockImplementationOnce(async () => snapshot);
    const program = (await snapshot.getDefaultProjectForFile(app))!.program;
    const resolution = vi.spyOn(program, 'getResolvedModule');
    const dispose = vi.spyOn(snapshot, 'dispose');
    return {program, resolution, dispose};
  }
  const lagging = new Map([[app, 'older']]);
  const cold = await candidate();
  await assert.rejects(
    connection.openProject(association, [app], undefined, {expected: lagging}),
    /synchronized/
  );
  assert.equal(cold.resolution.mock.calls.length, 0);
  assert.equal(cold.dispose.mock.calls.length, 1);
  const project = await connection.openProject(association, [app], undefined, {
    expected,
  });
  const previous = project.current();
  const early = await candidate();
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, {expected: lagging}),
    /synchronized/
  );
  assert.equal(early.resolution.mock.calls.length, 0);
  assert.equal(early.dispose.mock.calls.length, 1);
  assert.equal(project.current(), previous);

  const late = await candidate();
  const source = late.program.getSourceFile.bind(late.program);
  let discovered = false;
  vi.spyOn(late.program, 'getSourceFile').mockImplementation(async (file) => {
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
  assert.ok(late.resolution.mock.calls.length > 0);
  assert.equal(late.dispose.mock.calls.length, 1);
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
    reads.mockImplementationOnce(async () => candidate);
    const dispose = vi.spyOn(candidate, 'dispose');
    const refresh = () =>
      connection.refreshProject(project, [app, extra], undefined, {expected});
    await assert.rejects(refresh(), ServerSynchronizationError);
    assert.equal(dispose.mock.calls.length, 1);
    assert.equal(project.current(), before);
    assert.equal(project.current()!.generation, generation);
    assert.equal(await project.sourceText(tracked), text);
    await assert.rejects(project.templates.analyzeFile(extra), /scope/);

    sources.set(missing, removed);
    await refresh();
    assert.ok(project.current()!.generation > generation);
    assert.ok(project.current()!.byTagName('x-counter'));
    assert.equal((await project.templates.analyzeFile(extra)).fileName, extra);
    assert.equal(dispose.mock.calls.length, 1);
  });
}

test('a newly matched root cannot be excluded by a lagging canonical program', async (t) => {
  const {api, connection, sources, acquire, reads} = await fixture(t);
  sources.set(appConfig, JSON.stringify({include: ['*.ts']}));
  const association = (await connection.defaultProject(app))!;
  const project = await connection.openProject(association, [app]);
  const prior = project.inputs();
  const stale = await acquire();
  const dispose = vi.spyOn(stale, 'dispose');
  const added = '/app/new-registration.ts';
  const text = 'interface Window { ready: boolean }';
  sources.set(added, text);
  const parse = vi
    .spyOn(api, 'parseConfigFile')
    .mockImplementation(async (file) => {
      assert.equal(file, appConfig);
      const snapshot = await acquire();
      try {
        return (await snapshot.getDefaultProjectForFile(app))!
          .parsedCommandLine;
      } finally {
        await snapshot.dispose();
      }
    });
  const options = {
    expected: new Map([[added, text]]),
    verifyRoots: new Set([added]),
  };
  reads.mockImplementationOnce(async () => stale);
  await assert.rejects(
    connection.refreshProject(project, [app], undefined, options),
    ServerSynchronizationError
  );
  assert.equal(dispose.mock.calls.length, 1);
  assert.equal(project.inputs(), prior);

  await connection.refreshProject(project, [app], undefined, options);
  assert.equal(await project.sourceText(added), text);
  assert.equal(parse.mock.calls.length, 1);

  await connection.refreshProject(project, [app], undefined, {
    expected: new Map([[second, sources.get(second)!]]),
    verifyRoots: new Set([second]),
  });
  assert.equal(parse.mock.calls.length, 2);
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
  assert.equal(close.mock.calls.length, 0);
  await connection.refreshProject(independent, [app]);
  assert.equal(await independent.sourceText(component), sources.get(component));
});

test('readers retain the old program until stale work exits and cancellation cannot undo commit', async (t) => {
  const {connection, acquire, reads, sources} = await fixture(t);
  const owner = (await connection.defaultProject(app))!;
  async function lease() {
    const snapshot = await acquire();
    const dispose = snapshot.dispose.bind(snapshot);
    const retire = vi.spyOn(snapshot, 'dispose');
    reads.mockImplementationOnce(async () => snapshot);
    return {snapshot, retire, dispose};
  }
  const initial = await lease();
  const project = await connection.openProject(owner, [app]);
  const old = project.current()!;
  const program = (await initial.snapshot.getDefaultProjectForFile(app))!
    .program;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const source = program.getSourceFile.bind(program);
  const hold = vi.spyOn(program, 'getSourceFile');
  // The first read validates the scope on the mutation queue. Pause the following template read.
  hold.mockImplementationOnce(source).mockImplementationOnce(async (file) => {
    entered.resolve();
    await resume.promise;
    return source(file);
  });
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
    assert.equal(initial.retire.mock.calls.length, 0);
    assert.equal(await project.sourceText(app), sources.get(app));
  } finally {
    resume.resolve();
  }
  await assert.rejects(reading, /superseded|stale|current/);
  assert.equal(project.templates.current(), undefined);
  assert.equal(initial.retire.mock.calls.length, 1);
  const previous = project.current();
  const rejected = await lease();
  const controller = new AbortController();
  const candidate = (await rejected.snapshot.getDefaultProjectForFile(app))!
    .program;
  const resolveModule = candidate.getResolvedModule.bind(candidate);
  vi.spyOn(candidate, 'getResolvedModule').mockImplementation(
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
  assert.equal(rejected.retire.mock.calls.length, 1);

  const late = new AbortController();
  const third = await lease();

  const retiring = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  second.retire.mockImplementationOnce(async () => {
    retiring.resolve();
    await release.promise;
    await second.dispose();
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
  assert.equal(second.retire.mock.calls.length, 1);
  await Promise.all([project.dispose(), project.dispose()]);
  assert.equal(third.retire.mock.calls.length, 1);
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

  const registry = Reflect.get(
    first.templates,
    'registry'
  ) as LazyRegistrySession;
  const admit = vi.spyOn(registry, 'collectScope');
  const local = await first.templates.analyzeFiles(
    [app],
    undefined,
    undefined,
    [extra, app]
  );
  assert.deepEqual(
    local.map((result) => result.fileName),
    [app]
  );
  assert.deepEqual(
    admit.mock.calls.map((call) => call[0]),
    [[app]]
  );
  admit.mockRestore();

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
  reads.mockImplementationOnce(async () => candidate);
  const program = (await candidate.getDefaultProjectForFile(app))!.program;
  const resolveModule = program.getResolvedModule.bind(program);
  let current = true;
  vi.spyOn(program, 'getResolvedModule').mockImplementation(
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
    const publish = vi.spyOn(TemplateDocumentsCache.prototype, 'publish');
    const intercepted = vi
      .spyOn(registry, 'enrich')
      .mockImplementationOnce(async (...args: Parameters<typeof enrich>) => {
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
      });

    const request =
      operation === 'batch'
        ? project.templates.analyzeFiles([app], {signal})
        : project.templates.completeProperties(app, position, {signal});
    await assert.rejects(request, /superseded/);
    assert.equal(intercepted.mock.calls.length, 1);
    assert.equal(project.current()!.generation, initial.generation + 1);
    assert.equal(project.templates.current(), previous);
    assert.equal(publish.mock.calls.length, 0);
    if (operation === 'completion') {
      const items = await project.templates.completeProperties(app, position);
      assert.ok(items.some(({name}) => name === 'count'));
      assert.equal(publish.mock.calls.length, 1);
      return;
    }

    const [result] = await project.templates.analyzeFiles([app]);
    assert.equal(result.generation, project.current()!.generation);
    assert.equal(result.diagnostics[0].source, 'no-incompatible-type-binding');
    assert.equal(project.templates.current(), result);
    assert.equal(publish.mock.calls.length, 1);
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
  const [initial, base] = reads.mock.calls.at(-1)!;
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
  assert.deepEqual(reads.mock.calls.at(-1)![0], {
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

test('observed importer order is distinct from subscription membership', async (t) => {
  const {connection, sources} = await fixture(t);
  const x = '/app/x.ts',
    y = '/app/y.ts',
    extra = '/app/extra.ts';
  for (const [path, name] of [
    [x, 'X'],
    [y, 'Y'],
    [extra, 'Extra'],
  ])
    sources.set(
      path,
      'export class ' +
        name +
        " extends HTMLElement {} customElements.define('x-" +
        name.toLowerCase() +
        "'," +
        name +
        ');'
    );
  const prefix = "import './x.js'; import './y.js';";
  sources.set(app, prefix);
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const project = await connection.openProject(association, [app]);
  const prior = project.inputs()!;
  const before = project.current()!;
  const update = async (text: string) => {
    const previousText = sources.get(app)!;
    sources.set(app, text);
    await connection.refreshProject(project, [app], undefined, {
      documentEdit: {
        fileName: app,
        baseSnapshotId: project.current()!.snapshotId,
        previousText,
      },
      expected: new Map([[app, text]]),
      isCurrent: () => true,
    });
    return project.inputs()!;
  };
  const reverse = "import './y.js'; import './x.js';";
  const reOrdered = await update(reverse);
  assert.ok(reOrdered.observedTransition?.stableInputs);
  assert.deepEqual(new Set(reOrdered.sources), new Set(prior.sources));
  assert.equal(reOrdered.sources, prior.sources);
  assert.equal(reOrdered.roots, prior.roots);
  assert.notEqual(project.current(), before);
  const added = await update(reverse + " import './extra.js';");
  assert.notEqual(added.sources, reOrdered.sources);
  assert.ok(added.sources.includes(extra));
  assert.equal(added.extendedConfigs, prior.extendedConfigs);
  assert.equal(added.roots, prior.roots);
  assert.ok(project.current()?.byTagName('x-extra'));
  const removed = await update(reverse);
  assert.ok(!removed.sources.includes(extra));
  assert.ok(!project.current()?.byTagName('x-extra'));
  assert.ok(added.sources.includes(extra));
});

test('unrelated open tabs require one lookup and no traversal of the published records', async (t) => {
  const {acquire, sources} = await fixture(t);
  const snapshot = await acquire();
  try {
    const project = (await snapshot.getDefaultProjectForFile(app))!;
    const expected = new Map([
      [app, sources.get(app)!],
      [second, sources.get(second)!],
    ]);
    const reads = vi.spyOn(project.program, 'getSourceFile');
    const validate = createSourceValidator(
      project,
      undefined,
      [app],
      expected,
      new Set(),
      await captureInputs(project),
      () => {}
    );
    await validate();
    const records = vi.fn(() => []);
    const view = {
      get components() {
        return records();
      },
    } as unknown as NonNullable<Parameters<typeof validate>[0]>;
    await validate(view, () => false);
    assert.equal(records.mock.calls.length, 0);
    assert.equal(
      reads.mock.calls.filter((call) => call[0] === second).length,
      1
    );
    // Negative evidence is valid only for this candidate. An input discovered
    // during the second phase is still mandatory.
    await assert.rejects(
      validate(view, (file) => file === second),
      ServerSynchronizationError
    );
  } finally {
    await snapshot.dispose();
  }
});

test('project rule profile follows the owning lease across JSONC, multiple bases and rejected refreshes', async (t) => {
  const {connection, sources} = await fixture(t);
  const base = '/app/levels.json';
  const fallback = '/app/defaults.json';
  const plugin = {
    name: 'ts7-lit-analyzer',
    strict: true,
    skipUnknownTags: true,
    rules: {'no-unknown-tag-name': [2]},
  };
  const json = (plugins: unknown[]) =>
    '{// Project settings\n"compilerOptions":{"plugins":' +
    JSON.stringify(plugins) +
    ',},}';
  const root = (plugins?: unknown[]) =>
    JSON.stringify({
      extends: ['./defaults', './levels.json', './extra.json'],
      compilerOptions: {strict: true, plugins},
      files: ['app.ts'],
    });
  sources.set(appConfig, root());
  sources.set(
    fallback,
    json([{...plugin, strict: false, rules: {'no-unknown-event': true}}])
  );
  sources.set(base, json([plugin]));
  sources.set('/app/extra.json', '{"compilerOptions":{"skipLibCheck":true}}');
  const code = [
    "import {html} from 'lit-html';",
    'html`<x-absent></x-absent><button .excess=${1} @mystery=${() => {}}></button>`;',
  ].join('\n');
  for (const file of [app, second, loose]) sources.set(file, code);
  sources.set(
    '/node_modules/lit-html/package.json',
    '{"name":"lit-html","types":"index.d.ts"}'
  );
  sources.set(
    '/node_modules/lit-html/index.d.ts',
    'export declare function html(strings: TemplateStringsArray, ...values: unknown[]): unknown;'
  );
  async function open(file: string) {
    const association = await connection.defaultProject(file);
    assert.ok(association);
    const session = await connection.openProject(association, [file]);
    const findings = async () => {
      const [result] = await session.templates.analyzeFiles([file]);
      assert.equal(result.documents.length, 1);
      return result.diagnostics
        .map(({source, severity}) => [source, severity])
        .sort();
    };
    return {session, findings};
  }
  const {session, findings} = await open(app);
  const configured = [
    ['no-unknown-property', 'warning'],
    ['no-unknown-tag-name', 'error'],
  ];
  assert.deepEqual(await findings(), configured);
  const initial = session.templates;
  for (const other of [second, loose])
    assert.deepEqual(await (await open(other)).findings(), []);
  const refresh = (file: string, text: string) =>
    connection.refreshProject(session, [app], undefined, {
      expected: new Map([[file, text]]),
    });
  const update = (file: string, text: string) => {
    sources.set(file, text);
    return refresh(file, text);
  };
  const changed = json([{name: plugin.name, rules: {'no-unknown-event': 1}}]);
  await assert.rejects(refresh(base, changed), ServerSynchronizationError);
  assert.equal(session.templates, initial);
  assert.deepEqual(await findings(), configured);
  await update(base, changed);
  assert.equal(session.templates, initial);
  assert.deepEqual(await findings(), [['no-unknown-event', 'warning']]);
  for (const plugins of [
    [],
    [{name: 'ts-lit-plugin', strict: true}],
    [{name: 'other'}],
  ]) {
    await update(appConfig, root(plugins));
    assert.deepEqual(await findings(), []);
  }
  await update(
    appConfig,
    root([
      {
        ...plugin,
        disable: true,
        htmlTemplateTags: ['other'],
        customHtmlData: ['missing.json'],
        unknown: true,
        logging: 0,
      },
    ])
  );
  assert.deepEqual(await findings(), configured);
  await update(appConfig, root());
  await update(base, json([plugin]));
  assert.deepEqual(await findings(), configured);
});

test('a configuration-only refresh switches the stylesheet parser and rule profile', async (t) => {
  const {connection, sources} = await fixture(t);
  const config = (settings: object) =>
    JSON.stringify({
      compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', ...settings}]},
      files: ['app.ts'],
    });
  sources.set(app, 'theme.sheet`$ink: red; a {color: $ink}`;');
  sources.set(appConfig, config({cssTemplateTags: ['theme.sheet']}));
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const session = await connection.openProject(association, [app]);
  const before = await session.templates.analyzeFile(app);
  assert.equal(before.cssDocuments[0]?.language, 'css');
  assert.ok(before.diagnostics.length);
  const text = config({
    scssTemplateTags: ['theme.sheet'],
    skipCssChecks: true,
    rules: {'no-invalid-css': [2]},
  });
  sources.set(appConfig, text);
  await connection.refreshProject(session, [app], undefined, {
    expected: new Map([[appConfig, text]]),
  });
  const after = await session.templates.analyzeFile(app);
  assert.equal(after.cssDocuments[0]?.language, 'scss');
  assert.deepEqual(after.diagnostics, []);
  assert.equal(session.inputs()?.ruleProfile?.rules['no-invalid-css'], 'error');
});

test('project rule profile rejects invalid overrides as a whole and uses CLI aliases without leaking settings', async (t) => {
  const {connection, sources} = await fixture(t);
  const analyzer = {name: 'ts7-lit-analyzer', strict: true};
  const json = (plugins: unknown[]) =>
    JSON.stringify({
      compilerOptions: {strict: true, plugins},
      files: ['app.ts'],
    });
  const association = await connection.defaultProject(app);
  assert.ok(association);
  const session = await connection.openProject(association, [app]);
  async function configure(...plugins: unknown[]) {
    const text = json(plugins);
    sources.set(appConfig, text);
    await connection.refreshProject(session, [app], undefined, {
      expected: new Map([[appConfig, text]]),
    });
    const profile = session.inputs()!.ruleProfile;
    assert.ok(profile);
    assert.ok(Object.isFrozen(profile) && Object.isFrozen(profile.rules));
    return profile;
  }
  for (const plugins of [
    [analyzer, analyzer],
    [{...analyzer, strict: 'private'}],
    [{...analyzer, skipUnknownSlots: 'private'}],
    [{...analyzer, rules: 'private'}],
    [
      {
        ...analyzer,
        rules: {'no-unknown-event': true, 'no-unknown-tag-name': '2'},
      },
    ],
    [{...analyzer, rules: {'no-unknown-event': [0, 2]}}],
    [{...analyzer, rules: {'no-invalid-css': 'invalid'}}],
    [
      {
        ...analyzer,
        scssTemplateTags: ['private'],
        cssTemplateTags: ['private'],
      },
    ],
    [{...analyzer, scssTemplateTags: ['private!!']}],
    [{...analyzer, rules: {'no-private-rule': true}}],
  ]) {
    const bad = await configure(...plugins);
    assert.equal(bad.strict, false);
    assert.deepEqual(bad.rules, {});
    assert.ok(bad.warning);
    assert.doesNotMatch(JSON.stringify(bad), /private/);
  }
  const enabled = await configure({
    ...analyzer,
    skipTypeChecking: true,
    checkUnknownEvents: true,
    rules: {
      'no-incompatible-type-binding': [2],
      'no-unknown-tag-name': ['warning'],
    },
  });
  assert.equal(enabled.strict, true);
  assert.equal(enabled.warning, undefined);
  assert.deepEqual(enabled.rules, {
    'no-unknown-event': 'warn',
    'no-unknown-tag-name': 'warn',
    'no-invalid-boolean-binding': 'off',
    'no-noncallable-event-binding': 'off',
    'no-boolean-in-attribute-binding': 'off',
    'no-complex-attribute-binding': 'off',
    'no-nullable-attribute-binding': 'off',
    'no-incompatible-type-binding': 'error',
    'no-incompatible-property-type': 'off',
  });
});

test('project rule profile can accept saved plugin data only with same SDK and compiler input proof', async (t) => {
  const {connection, sources, api} = await fixture(t);
  const parent = '/app/base.json';
  sources.set(
    appConfig,
    JSON.stringify({extends: './base.json', files: ['app.ts']})
  );
  const plugin = {name: 'ts7-lit-analyzer', strict: true};
  const other = {name: 'another', value: 1};
  const initial = {
    compilerOptions: {
      strict: true,
      plugins: [other, {...plugin, strict: false}],
    },
  };
  const updated = {compilerOptions: {strict: true, plugins: [other, plugin]}};
  sources.set(parent, JSON.stringify(initial));
  const owner = await connection.defaultProject(app);
  assert.ok(owner);
  const session = await connection.openProject(owner, [app]);
  assert.equal(session.inputs()?.ruleProfile?.strict, false);
  let current: unknown = initial;
  const sdk = vi
    .spyOn(api, 'readConfigFile')
    .mockImplementation(async (file) => {
      assert.equal(file, parent);
      return {config: current};
    });
  const refresh = (text: string) =>
    connection.refreshProject(session, [app], undefined, {
      expected: new Map([[parent, text]]),
    });
  const saved = '// Editor settings\n' + JSON.stringify(updated);
  await assert.rejects(refresh(saved), ServerSynchronizationError);
  const first = session.current();
  current = updated;
  await refresh(saved);
  assert.equal(session.inputs()?.ruleProfile?.strict, true);
  assert.notEqual(session.current(), first);
  assert.equal(sdk.mock.calls.length, 2);
  const accepted = session.inputs();
  const after = session.current();
  for (const incompatible of [
    {...updated, extends: 'next'},
    {...updated, include: ['a.ts']},
    {compilerOptions: {...updated.compilerOptions, strict: false}},
    {
      compilerOptions: {
        ...updated.compilerOptions,
        plugins: [{...other, value: 2}, plugin],
      },
    },
  ]) {
    current = incompatible;
    await assert.rejects(
      refresh(JSON.stringify(incompatible)),
      ServerSynchronizationError
    );
    assert.equal(session.current(), after);
    assert.equal(session.inputs(), accepted);
  }
  current = updated;
  await assert.rejects(refresh(saved + 'broken'), ServerSynchronizationError);
  assert.equal(sdk.mock.calls.length, 2);
  await refresh(JSON.stringify(initial));
  assert.equal(session.inputs()?.ruleProfile?.strict, false);
});

async function staleConfig(t: TestContext, initial: string) {
  const {sources, connection, api} = await fixture(t);
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'lit-saved-profile-'))
  );
  t.onTestFinished(() => rm(root, {recursive: true, force: true}));
  const base = join(root, 'policy.json');
  sources.set(appConfig, JSON.stringify({extends: base, files: ['app.ts']}));
  sources.set(base, initial);
  await writeFile(base, initial);
  const sdk = vi
    .spyOn(api, 'readConfigFile')
    .mockImplementation(async (file) => {
      assert.equal(file, base);
      return {config: JSON.parse(await readFile(file, 'utf8'))};
    });
  const owner = await connection.defaultProject(app);
  assert.ok(owner);
  return {
    connection,
    base,
    open: () => connection.openProject(owner, [app]),
    sdk,
  };
}

for (const plugins of [
  undefined,
  [],
  [{name: 'ts7-lit-analyzer', strict: false}],
]) {
  test(
    'project rule profile revalidates the first saved setting on a new lease from ' +
      JSON.stringify(plugins),
    async (t) => {
      const initial = JSON.stringify({compilerOptions: {plugins}}).replace(
        'ts7-lit-analyzer',
        'ts7-lit-\\u0061nalyzer'
      );
      const {open, base, connection, sdk} = await staleConfig(t, initial);
      const first = await open();
      assert.equal(first.inputs()?.ruleProfile?.strict, false);
      const text = JSON.stringify({
        compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', strict: true}]},
      });
      await writeFile(base, text);
      await connection.refreshProject(first, [app], undefined, {
        expected: new Map([[base, text]]),
      });
      assert.equal(first.inputs()?.ruleProfile?.strict, true);
      await first.dispose();
      const next = await open();
      assert.equal(next.inputs()?.ruleProfile?.strict, true);
      assert.equal(sdk.mock.calls.length, 2);
    }
  );
}

test('project rule profile distinguishes a missing array from a replacement that drops an inherited plugin', async (t) => {
  const {sources, connection, api} = await fixture(t);
  const root = {extends: './base.json', files: ['app.ts']};
  sources.set(appConfig, JSON.stringify(root));
  sources.set(
    '/app/base.json',
    JSON.stringify({
      compilerOptions: {
        plugins: [{name: 'other'}, {name: 'ts7-lit-analyzer', strict: true}],
      },
    })
  );
  const owner = await connection.defaultProject(app);
  assert.ok(owner);
  const session = await connection.openProject(owner, [app]);
  assert.equal(session.inputs()?.ruleProfile?.strict, true);
  const updated = {...root, compilerOptions: {plugins: []}};
  const sdk = vi.spyOn(api, 'readConfigFile').mockImplementation(async () => ({
    config: updated,
  }));
  await assert.rejects(
    connection.refreshProject(session, [app], undefined, {
      expected: new Map([[appConfig, JSON.stringify(updated)]]),
    }),
    ServerSynchronizationError
  );
  assert.equal(sdk.mock.calls.length, 0);
  assert.equal(session.inputs()?.ruleProfile?.strict, true);
});

test('project rule profile seals saved evidence after candidate watches attach', async (t) => {
  const config = (strict: boolean) =>
    JSON.stringify({
      compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', strict}]},
    });
  const {base, connection, open} = await staleConfig(t, config(false));
  const session = await open();
  const prior = session.current();
  let changed = false;
  await assert.rejects(
    connection.refreshProject(session, [app], undefined, {
      async inspectInputs() {
        if (!changed) {
          changed = true;
          await writeFile(base, config(true));
        }
        return undefined;
      },
    }),
    ServerSynchronizationError
  );
  assert.ok(changed);
  assert.equal(session.current(), prior);
  await connection.refreshProject(session, [app]);
  assert.equal(session.inputs()?.ruleProfile?.strict, true);
});

test('project rule profile drains concurrent configuration reads before releasing the snapshot', async (t) => {
  const {connection, sources, acquire, reads} = await fixture(t);
  sources.set(
    appConfig,
    JSON.stringify({extends: './base.json', files: ['app.ts']})
  );
  sources.set('/app/base.json', '{}');
  const owner = await connection.defaultProject(app);
  assert.ok(owner);
  const lease = await acquire();
  reads.mockImplementationOnce(async () => lease);
  const project = await lease.getDefaultProjectForFile(app);
  assert.ok(project);
  const pending = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const dispose = vi.spyOn(lease, 'dispose');
  vi.spyOn(project.program, 'getConfigSourceFile').mockImplementation(
    async (file) => {
      if (file === appConfig) throw Error('config unavailable');
      entered.resolve();
      await pending.promise;
      return undefined;
    }
  );
  const rejected = assert.rejects(
    connection.openProject(owner, [app]),
    /config unavailable/
  );
  await entered.promise;
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(dispose.mock.calls.length, 0);
  } finally {
    pending.resolve();
    await rejected;
  }
  assert.equal(dispose.mock.calls.length, 1);
});

test('project rule profile rejects an unreadable or removed base instead of resurrecting an old profile', async (t) => {
  const strict = JSON.stringify({
    compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', strict: true}]},
  });
  const {base, open} = await staleConfig(t, strict);
  const session = await open();
  assert.equal(session.inputs()?.ruleProfile?.strict, true);
  await session.dispose();
  await rm(base);
  await assert.rejects(open(), ServerSynchronizationError);
  await mkdir(base);
  await assert.rejects(open(), ServerSynchronizationError);
  await rm(base, {recursive: true});
  await writeFile(base, strict.replace('true', 'false'));
  const repaired = await open();
  assert.equal(repaired.inputs()?.ruleProfile?.strict, false);
});

test('project rule profile can add or remove a local analyzer override over the same inherited entry', async (t) => {
  const {sources, connection, api} = await fixture(t);
  const root = {extends: './base.json', files: ['app.ts']};
  const override = (strict: boolean) => ({
    compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', strict}]},
  });
  const edited = {...root, ...override(false)};
  sources.set('/app/base.json', JSON.stringify(override(true)));
  let saved: unknown;
  const sdk = vi.spyOn(api, 'readConfigFile').mockImplementation(async () => ({
    config: saved,
  }));
  for (const initial of [root, edited]) {
    sources.set(appConfig, JSON.stringify(initial));
    const owner = await connection.defaultProject(app);
    assert.ok(owner);
    const session = await connection.openProject(owner, [app]);
    assert.equal(session.inputs()?.ruleProfile?.strict, initial === root);
    saved = initial === root ? edited : root;
    await connection.refreshProject(session, [app], undefined, {
      expected: new Map([[appConfig, JSON.stringify(saved)]]),
    });
    assert.equal(session.inputs()?.ruleProfile?.strict, saved === root);
    await session.dispose();
  }
  assert.equal(sdk.mock.calls.length, 2);
});

for (const added of [true, false]) {
  test(
    'project rule profile refuses to ' +
      (added ? 'mask' : 'unmask') +
      ' an unrelated plugin from another base before synchronization',
    async (t) => {
      const {sources, connection, api} = await fixture(t);
      const second = '/app/b.json';
      const entry = (strict: boolean) => ({name: 'ts7-lit-analyzer', strict});
      sources.set(
        appConfig,
        JSON.stringify({extends: ['./a.json', './b.json'], files: ['app.ts']})
      );
      sources.set(
        '/app/a.json',
        JSON.stringify({
          compilerOptions: {plugins: [{name: 'other'}, entry(true)]},
        })
      );
      const local = {compilerOptions: {plugins: [entry(false)]}};
      sources.set(second, JSON.stringify(added ? {} : local));
      const owner = await connection.defaultProject(app);
      assert.ok(owner);
      const session = await connection.openProject(owner, [app]);
      const old = session.inputs();
      assert.equal(old?.ruleProfile?.strict, added);
      const saved = added ? local : {};
      const sdk = vi
        .spyOn(api, 'readConfigFile')
        .mockImplementation(async () => ({
          config: saved,
        }));
      const expected = new Map([[second, JSON.stringify(saved)]]);
      await assert.rejects(
        connection.refreshProject(session, [app], undefined, {expected}),
        ServerSynchronizationError
      );
      assert.equal(sdk.mock.calls.length, 0);
      assert.equal(session.inputs(), old);
      sources.set(second, JSON.stringify(saved));
      await connection.refreshProject(session, [app], undefined, {expected});
      assert.equal(session.inputs()?.ruleProfile?.strict, !added);
    }
  );
}

for (const [scope, options, restricted] of [
  ['ordinary local include', {include: ['*.ts', 'src/*.ts']}, true],
  ['no explicit include', {compilerOptions: {strict: true}}, true],
  ['no raw selection', {}, false],
  [
    'a local override of inherited patterns',
    {extends: './base.json', include: ['*.ts']},
    true,
  ],
  ['listed roots', {files: ['app.ts']}, true],
  ['external include', {include: ['*.ts', '../future/*.ts']}, false],
  [
    'a custom module path',
    {
      files: ['app.ts'],
      compilerOptions: {paths: {'future/*': ['../future/*']}},
    },
    false,
  ],
  [
    'virtual roots',
    {files: ['app.ts'], compilerOptions: {rootDirs: ['.', '../future']}},
    false,
  ],
  ['unverified parent selection', {extends: './base.json'}, false],
] as const) {
  test('additional lookup directory evidence with ' + scope, async (t) => {
    const {connection, sources} = await fixture(t);
    sources.set(
      '/app/base.json',
      JSON.stringify({include: ['*.ts', '../empty/*.ts']})
    );
    sources.set(appConfig, JSON.stringify(options));
    sources.set(app, "import '../future/absent.js';");
    const owner = await connection.defaultProject(app);
    assert.ok(owner);
    const project = await connection.openProject(owner, [app]);
    assert.deepEqual(
      project.inputs()?.lookupDirectories,
      restricted ? ['/future'] : undefined
    );
  });
}

test('releasing an old stylesheet project cannot close a newer claim', async (t) => {
  const {connection, reads} = await fixture(t);
  const first = await connection.openStylesheetProject(appConfig);
  await Promise.all([first.dispose(), first.dispose()]);
  assert.equal(reads.mock.calls.length, 2);
  const next = await connection.openStylesheetProject(appConfig);
  await first.dispose();
  assert.equal(reads.mock.calls.length, 3);
  await assert.rejects(
    connection.openStylesheetProject(appConfig),
    /already open/
  );
  await next.dispose();
  assert.equal(reads.mock.calls.length, 4);
});

test('stylesheet refresh rejects lagging edits and removals from disk', async (t) => {
  const {connection, sources} = await fixture(t);
  const project = await connection.openStylesheetProject(appConfig);
  const before = project.current();
  const text = sources.get(app)! + '\nexport const version = 2;';
  const expected = new Map([[app, text]]);
  await assert.rejects(
    connection.refreshStylesheetProject(project, undefined, {expected}),
    ServerSynchronizationError
  );
  await assert.rejects(
    connection.refreshStylesheetProject(project, undefined, {
      absent: new Set([app]),
    }),
    ServerSynchronizationError
  );
  assert.equal(project.current(), before);
  sources.set(app, text);
  await connection.refreshStylesheetProject(project, undefined, {expected});
  assert.equal(await project.sourceText(app), text);
});
