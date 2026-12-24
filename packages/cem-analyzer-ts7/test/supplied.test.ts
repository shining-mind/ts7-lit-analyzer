import {createTestProject} from '../../../tests/project-builder.js';
import assert from 'node:assert/strict';
import {vi, test, type TestContext} from 'vitest';
import {mkdir, writeFile, rm, rename, symlink} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {
  observedResolutions,
  updateResolutions,
  verifyResolutions,
} from '../dist/session/resolution-inputs.js';
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  type Signature,
  type Program,
} from 'typescript/async';
import {createFileSystemLayer} from 'typescript/fs';
import {
  collectManifestDocumentation,
  createEmbeddedDiscovery,
  ProjectContext,
  suppliedSourceNames,
  withAnalyzerWork,
  type AnalyzerWork,
} from '../dist/embedded.js';
import type {DiscoveryResult, LazyDiscoverySession} from '../dist/index.js';
import {ComponentCollector} from '../dist/semantics/collector.js';
import {SessionConfiguration} from '../dist/session/configuration.js';
import {lookup} from '../dist/graph/lookup.js';
import {
  signatureInputs,
  signatureUsers,
} from '../dist/session/signature-inputs.js';
import {RegistrationIndex} from '../dist/registry/registration-index.js';
import type {DiscoverySnapshot} from '../dist/session/snapshot-factory.js';

const config = '/src/tsconfig.json';
const a = '/src/a.ts';
const b = '/src/b.ts';
const base = '/src/base.ts';
const register = '/src/register.ts';
const shared = '/src/shared.ts';
const globals = '/src/ambient.d.ts';
const roots = [a, b, register, shared, globals];
const settings = (compilerOptions: object = {}) =>
  JSON.stringify({
    files: roots,
    compilerOptions: {
      types: [],
      module: 'esnext',
      moduleResolution: 'bundler',
      ...compilerOptions,
    },
  });
const registration =
  "import {Button, Other} from './button.js'; customElements.define('x-button', Button);";
const consumer =
  "import './shared.js'; import 'ambient'; import './missing.js'; declare const html: any; html`<x-button .count=${'bad'}></x-button>`;";
function inputs() {
  return new Map([
    [config, settings()],
    [a, consumer],
    [b, "import './shared.js'; html`<x-table></x-table>`;"],
    [register, registration],
    [globals, "declare module 'ambient' {}"],
    [base, 'export class Base extends HTMLElement { /** Value */ count = 1; }'],
    [
      '/src/button.ts',
      "import {Base} from './base.js'; export class Button extends Base {} export class Other extends Base {}",
    ],
    [
      shared,
      `export class Input extends HTMLElement {
      count = 1;
      get label(): number { return 1; }
      set label(value: string) {}
      run(value: number) {}
    }
    customElements.define('x-input',Input);
    export class Table extends HTMLElement { count=1; }
    customElements.define('x-table',Table);`,
    ],
  ]);
}

async function setup(
  t: TestContext,
  files = inputs(),
  configure?: (program: Program) => void,
  initialOverlays?: ReadonlyMap<string, string>
) {
  const api = new API({cwd: '/src', runExternalCode: false});
  async function acquire(scope: string[]) {
    const snapshot = await api.createSnapshot({
      fileSystem: createFileSystemLayer([...files]),
      openProjects: [config],
      openFiles: scope,
      ensurePrograms: true,
    });
    const project = snapshot.getConfiguredProject(config);
    assert.ok(project);
    configure?.(project.program);
    return {snapshot, project, scope};
  }
  async function open(scope: string[]) {
    const context = new ProjectContext(api, 0, {
      ...(await acquire(scope)),
      ...(initialOverlays && {metadataOverlays: initialOverlays}),
    });
    const session = await createEmbeddedDiscovery(
      {
        mode: 'consumer',
        configFileName: config,
        currentDirectory: '/src',
        eagerness: 'lazy',
      },
      context
    );
    return {context, session};
  }
  const {context, session} = await open([a]);
  t.onTestFinished(async () => {
    await context.dispose();
    await api.close();
  });
  const refresh = async (scope = [a]) => {
    await context.refresh(() => acquire(scope));
    return session.collect();
  };
  async function compare(scope = [a]) {
    const cold = await open(scope);
    try {
      const current = await describe(session);
      assert.deepEqual(current, await describe(cold.session));
      for (const field of ['graph', 'indexGraph'] as const) {
        const actual = state(session)[field] ?? state(session).graph;
        const expected =
          state(cold.session)[field] ?? state(cold.session).graph;
        assert.deepEqual(actual.modules, expected.modules);
        assert.deepEqual(actual.unresolvedModules, expected.unresolvedModules);
      }
    } finally {
      await cold.context.dispose();
    }
    return session.collect();
  }
  return {api, files, refresh, session, context, compare, acquire};
}

function state(session: LazyDiscoverySession) {
  return (session as unknown as {state: DiscoverySnapshot}).state;
}

function byTag(result: DiscoveryResult, tag: string) {
  const record = result.components.find(
    (item) => item.declaration.tagName === tag
  );
  assert.ok(record, tag);
  return record;
}

async function describe(session: LazyDiscoverySession) {
  const {components} = await session.collect();
  const result = await session.enrich(
    components.map((item) => item.declarationEvidence.id)
  );
  const types = [];
  for (const record of result.components) {
    const id = record.declarationEvidence.id;
    types.push([id, (await session.getMemberType(id, 'count'))?.text]);
  }
  return JSON.parse(
    JSON.stringify(
      [
        components.map((item) => item.declaration.tagName),
        result.components,
        result.issues,
        types,
      ],
      (key, value) =>
        value === result.project.id || key === 'snapshotId' ? undefined : value
    )
  );
}

test('import coverage follows the supplied consumer graph independently of the project index', async (t) => {
  const files = inputs();
  files.set(a, "import './shared.js';");
  files.set(b, "import './missing.js'; import './other.js';");
  const {session, refresh, context, acquire} = await setup(t, files);
  const initial = await session.collect();
  assert.deepEqual(initial.observedImporters, [a, shared]);
  assert.deepEqual(initial.issues, []);
  assert.ok(
    state(session).indexGraph?.modules.some((item) => item.fileName === b)
  );

  const opened = await refresh([a, b]);
  assert.deepEqual(new Set(opened.observedImporters), new Set([a, b, shared]));
  assert.deepEqual(
    opened.issues.map((issue) => issue.moduleSpecifier),
    ['./missing.js', './other.js']
  );

  const closed = await refresh();
  assert.deepEqual(closed.observedImporters, [a, shared]);
  assert.deepEqual(closed.issues, []);

  const original = files.get(shared)!;
  files.set(shared, original + "import './b.js';");
  await refresh([a, b]);
  for (const collectTiming of [true, false]) {
    const supplied = await acquire([a]);
    const resolve = vi.spyOn(supplied.project.program, 'getResolvedModule');
    await context.refresh(async () => ({...supplied, collectTiming}));
    const retained = await session.collect();
    assert.deepEqual(retained.observedImporters, [a, shared, b]);
    assert.ok(Object.isFrozen(retained.observedImporters));
    assert.deepEqual(retained.issues, opened.issues);
    assert.equal(
      retained.moduleResolutionFallbackCount !== undefined,
      collectTiming
    );
    assert.deepEqual(
      resolve.mock.calls
        .filter(([file]) => file === b)
        .map(([, specifier]) => specifier)
        .sort(),
      ['./missing.js', './other.js']
    );
    const calls = resolve.mock.calls.length;
    const enriched = await session.enrich([
      byTag(retained, collectTiming ? 'x-input' : 'x-table').declarationEvidence
        .id,
    ]);
    assert.equal(enriched.observedImporters, retained.observedImporters);
    assert.equal(resolve.mock.calls.length, calls);
  }

  files.set('/src/missing.ts', 'export {};');
  files.set('/src/other.ts', 'export {};');
  const repaired = await refresh();
  assert.ok(repaired.observedImporters?.includes(b));
  assert.deepEqual(repaired.issues, []);

  files.set(shared, original);
  const dropped = await refresh();
  assert.deepEqual(dropped.observedImporters, [a, shared]);
  assert.ok(repaired.observedImporters?.includes(b));
  assert.equal(opened.issues.length, 2);
});

test('verified project edges, indexed facts and enrichment survive scope and template edits', async (t) => {
  const index = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  const collect = vi.spyOn(ComponentCollector.prototype, 'collectClass');
  const {session, refresh, files, compare} = await setup(t);
  const initial = await session.collect();
  const enriched = await session.enrich(
    ['x-button', 'x-input'].map(
      (tag) => byTag(initial, tag).declarationEvidence.id
    )
  );
  const edges = state(session).indexGraph!.modules.flatMap(
    (m) => m.dependencies
  );
  assert.ok(edges.length);
  const extended = await refresh([a, b]);
  assert.equal(extended.project, initial.project);
  assert.ok(extended.generation > enriched.generation);
  assert.notEqual(extended.snapshotId, initial.snapshotId);
  for (const item of enriched.components)
    assert.ok(extended.components.includes(item));
  const table = byTag(extended, 'x-table');
  const all = await session.enrich([table.declarationEvidence.id]);
  assert.notEqual(byTag(all, 'x-table'), table);
  files.set(a, consumer.replace('bad', 'updated'));
  for (const scope of [[a, b], [a], [a, b]]) {
    const result = await refresh(scope);
    for (const item of all.components)
      assert.ok(result.components.includes(item));
    for (const edge of state(session).indexGraph!.modules.flatMap(
      (m) => m.dependencies
    ))
      assert.ok(edges.includes(edge));
    assert.equal(index.mock.calls.length, 1);
    assert.equal(collect.mock.calls.length, 3);
  }
  await compare([a, b]);
});

test('base changes, registration offsets, redirects, additions and lost paths agree with fresh discovery', async (t) => {
  const {refresh, files, compare, session} = await setup(t);
  const first = await compare();
  const button = byTag(first, 'x-button');
  const input = byTag(first, 'x-input');
  files.set(base, files.get(base)!.replace('1', "'text'"));
  await refresh();
  let current = await compare();
  assert.notEqual(byTag(current, 'x-button'), button);
  assert.equal(byTag(current, 'x-input'), input);
  const start = byTag(current, 'x-button').registrations[0].range.start;
  files.set(register, '  ' + registration);
  await refresh();
  current = await compare();
  assert.equal(
    byTag(current, 'x-button').registrations[0].range.start,
    start + 2
  );
  assert.equal(button.registrations[0].range.start, start);
  for (const text of [
    registration.replace(', Button);', ', Other);'),
    registration + "customElements.define('x-other', Other);",
    "import {Button} from './button.js'; export {Button};",
    'export {};',
  ]) {
    files.set(register, text);
    await refresh();
    current = await compare();
    assert.equal(byTag(current, 'x-input'), input);
  }
  assert.ok(
    !current.components.some(
      (record) => record.declaration.tagName === 'x-button'
    )
  );
  assert.ok(!state(session).sourceFiles.has(base));
});

test('independent registrations in one module survive sibling base edits', async (t) => {
  const files = inputs();
  files.set(
    shared,
    files.get(shared)!.replace("customElements.define('x-input',Input);", '')
  );
  files.set(
    register,
    registration +
      "import {Input} from './shared.js'; customElements.define('x-input', Input);"
  );
  const {refresh, compare} = await setup(t, files);
  const original = await compare();
  files.set(base, files.get(base)!.replace('1', "'text'"));
  await refresh();
  const next = await compare();
  assert.equal(byTag(next, 'x-input'), byTag(original, 'x-input'));
  assert.notEqual(byTag(next, 'x-button'), byTag(original, 'x-button'));
});

test('unresolved and ambient edges, configuration and package redirection are verified independently', async (t) => {
  const files = inputs();
  files.set(
    a,
    consumer + " import 'choice'; import './left.js'; import './right.js';"
  );
  const path = '/src/node_modules/choice/package.json';
  files.set(path, '{"main":"../../left.js"}');
  for (const name of ['left', 'right']) {
    files.set(
      '/src/' + name + '.ts',
      'export class Side extends HTMLElement { ' + name + '=1; }'
    );
  }
  files.set(
    register,
    "import {Side} from 'choice'; customElements.define('x-choice', Side);"
  );
  const {refresh, compare, session} = await setup(t, files);
  const previous = await compare();
  const left = byTag(previous, 'x-choice');
  assert.ok(previous.resolutionFiles?.includes('/src/node_modules'));
  const names = await state(session).project.program.getSourceFileNames();
  files.set(path, '{"main":"../../right.js"}');
  await refresh();
  const redirected = await compare();
  assert.deepEqual(
    new Set(await state(session).project.program.getSourceFileNames()),
    new Set(names)
  );
  assert.notEqual(
    byTag(redirected, 'x-choice').declarationEvidence.id,
    left.declarationEvidence.id
  );
  assert.equal(byTag(previous, 'x-input'), byTag(redirected, 'x-input'));
  files.set('/src/missing.ts', 'export {};');
  await refresh();
  const repaired = await compare();
  assert.ok(previous.issues.length > repaired.issues.length);
  files.set(globals, 'interface GlobalThing { count:number; }');
  await refresh();
  const lost = await compare();
  assert.ok(lost.issues.length > repaired.issues.length);
  assert.notEqual(byTag(lost, 'x-input'), byTag(repaired, 'x-input'));
  files.set(config, settings({strict: true}));
  await refresh();
  assert.notEqual(byTag(await compare(), 'x-input'), byTag(lost, 'x-input'));
});

test('only retained member origins resolve lazily across repeated supplied successors', async (t) => {
  const {refresh, session, files, compare} = await setup(t);
  await compare();
  const original = await session.materializeTypes();
  const input = byTag(original, 'x-input');
  const stale = byTag(original, 'x-button');
  const id = input.declarationEvidence.id;
  const read = await session.getMemberType(id, 'count');
  const write = await session.getMemberWriteType(id, 'label');
  const other = await session.getMemberType(
    stale.declarationEvidence.id,
    'count'
  );
  const signature = input.members.find(
    (member) => member.memberName === 'run'
  )?.signature;
  const expression = await session.getTypeAtPosition(
    a,
    consumer.indexOf('bad')
  );
  assert.ok(read && write && other && signature && expression);
  assert.equal(read.text, other.text);
  files.set(base, files.get(base)!.replace('1', "'new'"));
  for (const scope of [[a], [a, b]]) {
    const resolver = vi.spyOn(
      Object.getPrototypeOf(state(session).memberTypes),
      'resolveReference'
    );
    const next = await refresh(scope);
    assert.equal(byTag(next, 'x-input'), input);
    assert.equal(resolver.mock.calls.length, 0);
    for (const reference of [
      other.reference,
      expression,
      {...read.reference, projectId: 'foreign'},
    ]) {
      await assert.rejects(
        session.getTypeText(reference),
        /different project or snapshot/
      );
    }
    assert.equal(await session.getTypeText(read.reference), 'number');
    assert.equal(await session.getTypeText(write.reference), 'string');
    const resolved: Signature = await state(
      session
    ).semantics.handles.resolveOperationHandle(signature, 'signature');
    assert.equal((await resolved.getParameters())[0].name, 'value');
    assert.equal(resolver.mock.calls.length, 3);
    resolver.mockRestore();
  }
});

test('failed staging preserves lazy eligibility and serializes subsequent enrichment', async (t) => {
  const {session, context, acquire, files, refresh} = await setup(t);
  const initial = await session.collect();
  const id = byTag(initial, 'x-button').declarationEvidence.id;
  const previous = await session.enrich([id]);
  const read = await session.getMemberType(id, 'count');
  assert.ok(read);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const controller = new AbortController();
  const original = files.get(base)!;
  files.set(base, original.replace('1', "'new'"));
  const pending = context.refresh(
    async () => ({
      ...(await acquire([a, b])),
      async validate() {
        entered.resolve();
        await resume.promise;
      },
    }),
    {signal: controller.signal}
  );
  await Promise.race([
    entered.promise,
    pending.then(() => assert.fail('expected validation')),
  ]);
  const more = session.enrich([
    byTag(initial, 'x-table').declarationEvidence.id,
  ]);
  try {
    assert.equal(await session.collect(), previous);
    assert.deepEqual(context.supplied?.scope, [a]);
    assert.equal(await session.getTypeText(read.reference), 'number');
    controller.abort();
  } finally {
    resume.resolve();
  }
  await assert.rejects(pending, {name: 'AbortError'});
  const enriched = await more;
  assert.equal(enriched.snapshotId, previous.snapshotId);
  assert.equal(byTag(enriched, 'x-button'), byTag(previous, 'x-button'));
  files.set(base, original);
  const next = await refresh([a, b]);
  assert.equal(byTag(next, 'x-table'), byTag(enriched, 'x-table'));
  assert.equal(await session.getTypeText(read.reference), 'number');
});

test('admission and discovery share membership only within the same supplied program', async (t) => {
  const {context, acquire} = await setup(t);
  const old = context.supplied!.project.program;
  const previous = await suppliedSourceNames(old);
  const next = await acquire([a, b]);
  const {program} = next.project;
  const calls = vi.spyOn(program, 'getSourceFileNames');
  const current = await suppliedSourceNames(program);
  assert.ok(Object.isFrozen(current));
  assert.notEqual(current, previous);

  await context.refresh(async () => next);
  assert.equal(
    await suppliedSourceNames(context.supplied!.project.program),
    current
  );
  assert.equal(calls.mock.calls.length, 1);
});

test('method template edits preserve dependency identities and relocate local evidence', async (t) => {
  const files = inputs();
  const source = [
    "import './shared.js'; declare const html: any;",
    'export class Demo extends HTMLElement {',
    '  render(){return html`<x-input @ready=${this.id}>😺</x-input>`;}',
    '  count = 2;',
    '}',
    'export class Next extends HTMLElement { count=3; }',
    "customElements.define('x-next',Next);",
    "declare global { interface HTMLElementTagNameMap { 'x-demo': Demo } }",
  ].join('\n');
  files.set(a, source);
  const {refresh, compare} = await setup(t, files);
  const original = await compare();
  const old = JSON.stringify(original.components);
  const dependency = byTag(original, 'x-input');
  const index = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  for (const text of [
    source.replace('@ready', '@re'),
    source.replace('<x-input', '<x-in'),
    source,
  ]) {
    files.set(a, text);
    const calls = index.mock.calls.length;
    const result = await refresh();
    assert.equal(index.mock.calls.length, calls);
    assert.equal(byTag(result, 'x-input'), dependency);
    assert.equal(JSON.stringify(original.components), old);
    await compare();
  }
  for (const changed of [
    source.replace('this.id', 'this.title'),
    source.replace('x-demo', 'x-renamed'),
    source.replace('x-next', 'x-extra'),
    source.replace('return html', 'return other'),
    source.replace('</x-input>`', '</x-input>'),
  ]) {
    files.set(a, changed);
    const calls = index.mock.calls.length;
    await refresh();
    assert.ok(index.mock.calls.length > calls);
    await compare();
  }
});

test('template edits move incomplete evidence inherited by other files', async (t) => {
  const files = inputs();
  files.set(
    '/src/node_modules/lit/package.json',
    JSON.stringify({name: 'lit', type: 'module', exports: './index.d.ts'})
  );
  files.set(
    '/src/node_modules/lit/index.d.ts',
    'export declare class LitElement extends HTMLElement {}'
  );
  const source = [
    "import {LitElement} from 'lit';",
    'declare const html: any;',
    'class Demo {render(){return html`<x-a>`;}}',
    'export class Parent extends LitElement { static properties = createProperties(); }',
  ].join('\n');
  files.set(a, source);
  files.set(
    b,
    "import {Parent} from './a.js'; export class Child extends Parent { value = 1; } customElements.define('x-child', Child);"
  );
  const {refresh, compare} = await setup(t, files);
  const old = byTag(await compare(), 'x-child');
  const issue = old.analysis.issues.find((i) => i.fileName === a);
  assert.ok(issue?.range);
  const prior = issue.range.start;
  files.set(a, source.replace('x-a', 'x-ab'));
  await refresh();
  const current = byTag(await compare(), 'x-child');
  assert.equal(
    current.analysis.issues.find((i) => i.fileName === a)?.range?.start,
    prior + 1
  );
  assert.equal(issue.range.start, prior);
});

test('cancelled library preparation drains the leased base before acquisition', async (t) => {
  const {context, session, compare} = await setup(t);
  const old = context.supplied!.project.program;
  const published = await session.collect();
  const controller = new AbortController();
  const read = old.getSourceFile.bind(old);
  let outstanding = 0;
  let acquired = false;
  const calls = vi
    .spyOn(old, 'getSourceFile')
    .mockImplementation(async (file: Parameters<typeof read>[0]) => {
      outstanding++;
      try {
        controller.abort();
        return await read(file);
      } finally {
        outstanding--;
      }
    });
  await assert.rejects(
    context.refresh(
      async () => {
        acquired = true;
        throw new Error('unexpected acquisition');
      },
      {signal: controller.signal}
    ),
    {name: 'AbortError'}
  );
  assert.ok(calls.mock.calls.length > 0);
  calls.mockRestore();
  assert.equal(outstanding, 0);
  assert.equal(acquired, false);
  assert.equal(await session.collect(), published);
  await compare();
});

for (const entry of ['index.d.ts', 'lib.dom.d.ts'])
  test(
    'same-path DOM library replacement and lib settings match fresh discovery: ' +
      entry,
    async (t) => {
      const files = inputs();
      const path = '/src/node_modules/@typescript/lib-dom/' + entry;
      const options = {lib: ['es2022', 'dom'], libReplacement: true};
      files.set(config, settings(options));
      files.set(
        '/src/node_modules/@typescript/lib-dom/package.json',
        JSON.stringify({name: '@typescript/lib-dom', types: entry})
      );
      const declarations = (type: string) =>
        'interface HTMLElement { platform: ' +
        type +
        ' } declare var HTMLElement: { prototype: HTMLElement; new(): HTMLElement };';
      files.set(path, declarations('number'));
      files.set(
        base,
        'export class Base extends HTMLElement { count = this.platform; }'
      );
      const {session, refresh, compare, context} = await setup(t, files);
      async function check(type: string) {
        const current = await compare();
        const id = byTag(current, 'x-button').declarationEvidence.id;
        assert.equal((await session.getMemberType(id, 'count'))?.text, type);
      }
      assert.ok(
        (await suppliedSourceNames(state(session).project.program)).includes(
          path
        )
      );
      await check('number');
      files.set(path, declarations('string'));
      if (entry === 'index.d.ts') await refresh();
      else {
        const old = state(session).project.program;
        assert.equal(
          (await old.getSourceFileMetadata(path))?.isDefaultLibrary,
          true
        );
        const calls = vi.spyOn(old, 'getSourceFile');
        await context.refresh(async (previous) => {
          assert.ok(calls.mock.calls.some((c) => c[0] === path));
          const snapshot = await previous.update({
            fileSystem: createFileSystemLayer([...files]),
            openProjects: [config],
            openFiles: [a],
            ensurePrograms: true,
          });
          const project = snapshot.getConfiguredProject(config);
          assert.ok(project);
          return {snapshot, project, scope: [a]};
        });
      }
      await check('string');
      files.set(config, settings({...options, lib: ['es2022']}));
      await refresh();
      const removed = await compare();
      assert.ok(
        !removed.components.some((c) => c.declaration.tagName === 'x-button')
      );
      files.set(config, settings(options));
      await refresh();
      await check('string');
    }
  );

test('an observed template change moves only the edited evidence and does no dependency work', async (t) => {
  const files = inputs();
  files.set(
    '/src/node_modules/lit/package.json',
    JSON.stringify({name: 'lit', type: 'module', exports: './index.d.ts'})
  );
  files.set(
    '/src/node_modules/lit/index.d.ts',
    'export declare class LitElement extends HTMLElement {}'
  );
  const source = [
    "import {LitElement} from 'lit'; import './shared.js';",
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[])=>string;',
    'export class Demo extends LitElement {',
    '  render(){return html`<x-input @ready=${this.id}>😺</x-input>`;}',
    '  /** @attr caption - A caption. */',
    "  caption = '';",
    '  count = 2;',
    '  fire(){this.dispatchEvent(new CustomEvent("done"));}',
    "  static properties = { count: { type: Number, attribute: 'item-count' } };",
    '}',
    'export class Next extends HTMLElement { count=3; }',
    "customElements.define('x-next',Next);",
    "declare global { interface HTMLElementTagNameMap { 'x-demo': Demo } }",
  ].join('\n');
  files.set(a, source);
  files.set(
    b,
    "import {Demo} from './a.js'; export class Derived extends Demo {} customElements.define('x-derived', Derived);"
  );
  const {session, acquire, compare, context} = await setup(t, files);
  const original = await compare();
  const originalRecords = JSON.stringify(original.components);
  const dependency = byTag(original, 'x-input');
  const initial = state(session);
  const demo = byTag(original, 'x-demo');
  const oldType = await session.getMemberType(
    demo.declarationEvidence.id,
    'count'
  );
  const otherType = await session.getMemberType(
    dependency.declarationEvidence.id,
    'count'
  );
  assert.ok(oldType && otherType);
  assert.ok(demo.memberConfigurations?.[0]?.options.length);
  assert.ok(demo.documentationEvidence?.length);
  assert.ok(demo.eventDispatches?.length);
  let previousText = source;
  const index = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  const collect = vi.spyOn(ComponentCollector.prototype, 'collectClass');
  for (const text of [
    source.replace('@ready', '@r'),
    source.replace('@ready', '@position-updated'),
    source,
    source.replace('😺', '😺😀'),
    source,
    source.replace('@ready=${this.id}', ''),
    source,
    source.replace('this.id', 'this.title'),
    source,
  ]) {
    const current = await session.collect();
    const previous = state(session);
    files.set(a, text);
    const candidate = await acquire([a]);
    const resolve = vi.spyOn(candidate.project.program, 'getResolvedModule');
    const metadata = vi.spyOn(
      candidate.project.program,
      'getSourceFileMetadata'
    );
    const reads = vi.spyOn(candidate.project.program, 'getSourceFile');
    const before = [index.mock.calls.length, collect.mock.calls.length];
    const change = {
      fileName: a,
      previousText,
      text,
      baseSnapshotId: current.snapshotId,
    };
    await context.refresh(
      async () => ({
        ...candidate,
        documentEdit: change,
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    const result = await session.collect();
    assert.deepEqual(context.observedTransition, {
      baseSnapshotId: current.snapshotId,
      files: [a],
      impact: 'local',
      stableInputs: true,
      generation: result.generation,
    });
    assert.notEqual(result.snapshotId, current.snapshotId);
    assert.equal(state(session).graph, initial.graph);
    assert.equal(state(session).indexGraph, initial.indexGraph);
    assert.equal(state(session).recovery, initial.recovery);
    assert.notEqual(state(session).semantics, previous.semantics);
    assert.deepEqual(
      [index.mock.calls.length, collect.mock.calls.length],
      before
    );
    assert.equal(resolve.mock.calls.length, 0);
    assert.equal(metadata.mock.calls.length, 1);
    assert.ok(reads.mock.calls.every((c) => c[0] === a));
    assert.equal(byTag(result, 'x-input'), dependency);
    assert.notEqual(byTag(result, 'x-demo'), byTag(current, 'x-demo'));
    assert.equal(JSON.stringify(original.components), originalRecords);
    assert.equal(await session.getTypeText(otherType.reference), 'number');
    await assert.rejects(session.getTypeText(oldType.reference));
    const query = await session.getMemberType(
      demo.declarationEvidence.id,
      'count'
    );
    assert.equal(query?.text, 'number');
    assert.equal(query?.reference.snapshotId, result.snapshotId);
    await compare();
    previousText = text;
  }
});

for (const growScope of [false, true]) {
  test(`a new receiver reads only its current class after ${growScope ? 'opening another consumer' : 'a local edit'}`, async (t) => {
    const files = inputs();
    const original = consumer + "export { Table as Alias } from './shared.js';";
    files.set(a, original);
    files.set(b, "export {Table as Second} from './shared.js';");
    const scope = growScope ? [a, b] : [a];
    const {session, context, acquire, compare, refresh} = await setup(t, files);
    const initial = await session.collect();
    const input = byTag(initial, 'x-input');
    const opened = await session.enrich([input.declarationEvidence.id]);
    const first = growScope ? await refresh(scope) : opened;
    assert.equal(byTag(first, 'x-input'), byTag(opened, 'x-input'));
    const text = original.replace('x-button', 'x-table');
    files.set(a, text);
    const successor = await acquire(scope);
    const check = vi.spyOn(successor.project.checker, 'getExportsOfModule');
    const read = vi.spyOn(successor.project.program, 'getSourceFile');
    const collect = vi.spyOn(ComponentCollector.prototype, 'collectClass');
    await context.refresh(
      async () => ({
        ...successor,
        documentEdit: {
          fileName: a,
          text,
          previousText: original,
          baseSnapshotId: first.snapshotId,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    assert.equal(context.observedTransition?.impact, 'local');
    const result = await session.enrich([
      byTag(first, 'x-table').declarationEvidence.id,
    ]);
    assert.equal(collect.mock.calls.length, 1);
    assert.equal(check.mock.calls.length, 0);
    assert.ok(
      !read.mock.calls.some((call) =>
        [base, register, b].includes(call[0] as string)
      )
    );
    assert.equal(byTag(first, 'x-input'), byTag(result, 'x-input'));
    assert.ok(
      byTag(result, 'x-table').consumerProvenance?.some(
        (item) => item.exportName === 'Alias' && item.module === a
      )
    );
    assert.equal(
      byTag(result, 'x-table').consumerProvenance?.some(
        (item) => item.exportName === 'Second' && item.module === b
      ),
      growScope
    );
    await compare(scope);
  });
}

test('nested markup keeps discovery local, calls and ambiguous signatures do not', async (t) => {
  const examples = [
    [
      '(strings:TemplateStringsArray,...values:unknown[])=>string',
      '<b>',
      '<i>',
      true,
    ],
    [
      '(strings:TemplateStringsArray,...values:unknown[])=>string',
      '${this.title}',
      '${this.read()}',
      false,
    ],
    [
      '<T>(strings:TemplateStringsArray,...values:T[])=>T',
      '${this.title}',
      '',
      false,
    ],
    [
      '{(s:TemplateStringsArray):string;(s:TemplateStringsArray,x:string):number}',
      '${this.title}',
      '',
      false,
    ],
    [
      '(strings:TemplateStringsArray,...values:unknown[])=>string',
      '${this.title}',
      '${this.title',
      false,
    ],
  ] as const;
  for (const [type, from, to, allowed] of examples) {
    const files = inputs();
    const previousText = [
      "import './shared.js';",
      'declare const html:' + type + ';',
      'declare function when(flag:boolean,callback:()=>unknown):unknown;',
      'export class View extends HTMLElement {',
      '  read(){return this.title;}',
      '  render(){return html`<x-input>${when(true,()=>html`<b>😺</b>`)}${this.title}</x-input>`;}',
      '  count=2;',
      '}',
      "customElements.define('x-view',View);",
    ].join('\n');
    files.set(a, previousText);
    const {session, context, acquire, compare} = await setup(t, files);
    const first = await session.collect();
    const text = previousText.replace(from, to);
    files.set(a, text);
    await context.refresh(
      async () => ({
        ...(await acquire([a])),
        documentEdit: {
          fileName: a,
          text,
          previousText,
          baseSnapshotId: first.snapshotId,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    assert.equal(
      context.observedTransition?.impact === 'local',
      allowed,
      type + ' ' + to
    );
    await compare();
  }
});

test('only direct tag expressions with fixed results reuse substitution evidence', async (t) => {
  for (const [wrapper, allowed] of [
    ['TAG;', true],
    ['export class View extends HTMLElement { render(){ TAG; } }', true],
    [
      'export class View extends HTMLElement { render(){ return when(true,()=>TAG); } }',
      true,
    ],
    ['export class View extends HTMLElement { field = TAG; }', false],
    [
      'export class View extends HTMLElement { render(){ return use(TAG); } }',
      false,
    ],
    ['const value = TAG;', false],
  ] as const) {
    const files = inputs();
    const previousText = [
      "import './shared.js';",
      'declare const html: (s:TemplateStringsArray,...values:unknown[])=>string;',
      'declare function when(flag:boolean,callback:()=>unknown):unknown;',
      'declare function use(value:string):string;',
      wrapper.replace('TAG', "html`<x-input .count=${'bad'}></x-input>`"),
    ].join('\n');
    files.set(a, previousText);
    const {session, context, acquire, compare} = await setup(t, files);
    const first = await session.collect();
    const text = previousText.replace("'bad'", "'new'");
    files.set(a, text);
    await context.refresh(
      async () => ({
        ...(await acquire([a])),
        documentEdit: {
          fileName: a,
          text,
          previousText,
          baseSnapshotId: first.snapshotId,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    assert.equal(
      context.observedTransition?.impact === 'local',
      allowed,
      wrapper
    );
    await compare();
  }
});

test('a wrong predecessor, changed membership, configuration or withdrawn ownership disables event reuse', async (t) => {
  const files = inputs();
  const {session, context, acquire, compare} = await setup(t, files);
  let previousText = files.get(a)!;
  for (const change of [
    'snapshot',
    'text',
    'config',
    'roots',
    'options',
    'owner',
    'cancel',
  ]) {
    const first = await session.collect();
    const text = previousText.replace('x-button', 'x-buttonx');
    files.set(a, text);
    if (change === 'config')
      files.set(
        config,
        JSON.stringify({...JSON.parse(settings()), exclude: ['other']})
      );
    if (change === 'roots') {
      files.set('/src/other.ts', 'export {};');
      files.set(
        config,
        JSON.stringify({
          ...JSON.parse(settings()),
          files: [...roots, '/src/other.ts'],
        })
      );
    }
    if (change === 'options') files.set(config, settings({strict: true}));
    const owner = new AbortController();
    const candidate = await acquire([a]);
    const refresh = context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          text,
          previousText: change === 'text' ? 'unverified' : previousText,
          baseSnapshotId: change === 'snapshot' ? 'old' : first.snapshotId,
        },
        assertCurrent() {
          owner.signal.throwIfAborted();
        },
        async validate() {
          if (change === 'owner' || change === 'cancel') owner.abort();
        },
      }),
      {
        observedEdit: true,
        ...(change === 'cancel' ? {signal: owner.signal} : {}),
      }
    );
    if (change === 'owner' || change === 'cancel') {
      await assert.rejects(refresh, {name: 'AbortError'});
      assert.equal((await session.collect()).snapshotId, first.snapshotId);
      files.set(a, previousText);
    } else {
      await refresh;
      assert.equal(context.observedTransition, undefined, change);
      previousText = text;
    }
    await compare();
  }
});

for (const [source, from, to] of [
  ['html`<x-a>`', '<x-a>', '<x-ab>'],
  ["() => html`<x-a>${'bad'}</x-a>`", "'bad'", "'new'"],
] as const) {
  test(
    'a template inside an event constructor changes public metadata: ' + source,
    async (t) => {
      const files = inputs();
      const previousText = [
        'declare const html:(s:TemplateStringsArray,...values:unknown[])=>string;',
        'declare function eventFor(value: string | (() => string)): typeof Event;',
        'export class Source extends HTMLElement {',
        '  fire(){return this.dispatchEvent(new (eventFor(' +
          source +
          "))('done'));}",
        '}',
        "customElements.define('x-source',Source);",
      ].join('\n');
      files.set(a, previousText);
      files.set(
        b,
        "import { Source } from './a.js'; export class Derived extends Source {} customElements.define('x-derived',Derived);"
      );
      const {context, acquire, compare} = await setup(t, files);
      const original = await compare();
      const text = previousText.replace(from, to);
      const event = (result: DiscoveryResult) =>
        byTag(result, 'x-source').declaration.events?.find(
          (e) => e.name === 'done'
        )?.type?.text;
      assert.ok(event(original)?.includes(from));
      files.set(a, text);
      await context.refresh(
        async () => ({
          ...(await acquire([a])),
          documentEdit: {
            fileName: a,
            text,
            previousText,
            baseSnapshotId: original.snapshotId,
          },
          assertCurrent() {},
          async validate() {},
        }),
        {observedEdit: true}
      );
      assert.equal(context.observedTransition?.impact, 'shared');
      const result = await compare();
      assert.ok(event(result)?.includes(to));
      assert.ok(event(original)?.includes(from));
      assert.notEqual(byTag(result, 'x-derived'), byTag(original, 'x-derived'));
    }
  );
}

test('a reordered scope cannot carry importer and alias order from a local edit', async (t) => {
  const files = inputs();
  files.set(a, consumer + "export { Table as First } from './shared.js';");
  files.set(
    b,
    "import './absent.js';export { Table as Second } from './shared.js';"
  );
  const {context, acquire, refresh, compare} = await setup(t, files);
  const previous = await refresh([a, b]);
  const previousText = files.get(a)!;
  const text = previousText.replace('x-button', 'x-table');
  files.set(a, text);
  await context.refresh(
    async () => ({
      ...(await acquire([b, a])),
      documentEdit: {
        fileName: a,
        text,
        previousText,
        baseSnapshotId: previous.snapshotId,
      },
      assertCurrent() {},
      async validate() {},
    }),
    {observedEdit: true}
  );
  assert.equal(context.observedTransition, undefined);
  const result = await compare([b, a]);
  assert.deepEqual(result.observedImporters?.slice(0, 2), [b, a]);
});

test('an input failure drains the other native reads before releasing the candidate', async (t) => {
  const {session, context, files, acquire} = await setup(t);
  const previous = await session.collect();
  const previousText = files.get(a)!;
  const text = previousText.replace('x-button', 'x-input');
  files.set(a, text);
  const acquired = await acquire([a]);
  const {program} = acquired.project;
  const release = vi.spyOn(acquired.snapshot, 'dispose');
  const get = program.getSourceFile.bind(program);
  const pending = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  vi.spyOn(program, 'getSourceFile').mockImplementation(async (file) => {
    started.resolve();
    await pending.promise;
    return get(file);
  });
  vi.spyOn(program, 'getSourceFileMetadata').mockImplementation(async () => {
    throw new Error('test metadata error');
  });
  const result = context.refresh(
    async () => ({
      ...acquired,
      documentEdit: {
        fileName: a,
        text,
        previousText,
        baseSnapshotId: previous.snapshotId,
      },
      assertCurrent() {},
      async validate() {},
    }),
    {observedEdit: true}
  );
  const failed = assert.rejects(result, /test metadata error/);
  try {
    await Promise.race([started.promise, failed]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(release.mock.calls.length, 0);
    assert.equal(await session.collect(), previous);
  } finally {
    pending.resolve();
  }
  await failed;
  assert.equal(release.mock.calls.length, 1);
  assert.equal(await session.collect(), previous);
});

for (const specifier of ['@test/self/choice.js', '#choice']) {
  test(
    'the importing package controls ' +
      specifier +
      ' even behind a nested manifest',
    async (t) => {
      const {api, context} = await setup(t);
      const {root} = createTestProject(t.onTestFinished);
      const importer = join(root, 'src', 'app.ts');
      const manifest = join(root, 'package.json');
      const nested = join(root, 'dist', 'package.json');
      await mkdir(join(root, 'dist'));
      await mkdir(join(root, 'src'));
      await writeFile(nested, '{}');
      for (const side of ['left', 'right']) {
        await writeFile(
          join(root, 'dist', side + '.d.ts'),
          'export declare const side: "' + side + '";'
        );
      }
      const change = (side: string) =>
        writeFile(
          manifest,
          JSON.stringify({
            name: '@test/self',
            type: 'module',
            exports: {'./choice.js': './dist/' + side + '.js'},
            imports: {'#choice': './dist/' + side + '.js'},
          })
        );
      const compiler = {
        module: ModuleKind.NodeNext,
        moduleResolution: ModuleResolutionKind.NodeNext,
      };
      async function resolveChoice() {
        const resolver = await api.createModuleResolver(compiler);
        try {
          return (
            await resolver.resolveModuleName(
              specifier,
              join(root, 'src'),
              ModuleKind.ESNext
            )
          ).resolvedModule;
        } finally {
          await resolver.dispose();
        }
      }
      await change('left');
      const left = await resolveChoice();
      assert.ok(left?.resolvedFileName.endsWith('/dist/left.d.ts'));
      const graph = () => ({
        rootFiles: [importer],
        unresolvedModules: [],
        modules: [
          {
            fileName: importer,
            provenance: [],
            dependencies: [
              {
                moduleSpecifier: specifier,
                resolutionMode: ModuleKind.ESNext as const,
                resolutionInputs: [nested],
              },
            ],
          },
        ],
      });
      const before = graph();
      const previous = observedResolutions(before);
      const supplied = {
        ...context.supplied!,
        resolutionChanges: new Set([manifest]),
        metadataChanged(): never {
          throw new Error('lag');
        },
      };
      const leased = vi
        .spyOn(supplied.project.program, 'getResolvedModule')
        .mockImplementation(async () => left);
      await change('right');
      const right = await resolveChoice();
      assert.ok(right?.resolvedFileName.endsWith('/dist/right.d.ts'));
      const next = graph();
      await assert.rejects(
        verifyResolutions(
          api,
          compiler,
          supplied,
          {graph: next},
          {graph: before}
        ),
        /lag/
      );
      assert.ok(previous.paths.includes(manifest));
      assert.ok(previous.paths.includes(join(root, 'src', 'package.json')));
      leased.mockImplementation(async () => right);
      await verifyResolutions(
        api,
        compiler,
        supplied,
        {graph: next},
        {graph: before}
      );
      assert.equal(leased.mock.calls.length, 2);
    }
  );
}

test('manifest removal and nearer installation veto a stale native lookup and drain failed reads', async (t) => {
  const {api, session, context} = await setup(t);
  const {root} = createTestProject(t.onTestFinished);
  const importer = join(root, 'src', 'app.ts');
  const packageDir = join(root, 'node_modules', '@test', 'router');
  const manifest = join(packageDir, 'package.json');
  const nested = join(packageDir, 'dist', 'package.json');
  const closer = join(root, 'src', 'node_modules', '@test', 'router');
  await mkdir(join(packageDir, 'dist'), {recursive: true});
  await mkdir(join(root, 'src'));
  await writeFile(manifest, '{}');
  await writeFile(nested, '{}');
  const graph = () => ({
    rootFiles: [importer],
    unresolvedModules: [],
    modules: [
      {
        fileName: importer,
        provenance: [],
        dependencies: [
          {
            moduleSpecifier: '@test/router/choice.js',
            resolutionMode: undefined,
            resolutionInputs: [nested],
          },
        ],
      },
    ],
  });
  const before = graph();
  const paths = observedResolutions(before).paths;
  assert.ok(paths.includes(manifest));
  assert.ok(paths.includes(join(root, 'src', 'node_modules')));
  const current = context.supplied!;
  const previous = await session.collect();
  const program = current.project.program;
  const match = await program.getResolvedModule(
    a,
    './shared.js',
    ModuleKind.ESNext
  );
  assert.ok(match);
  const known = vi
    .spyOn(program, 'getResolvedModule')
    .mockImplementation(async () => match);
  const supply = (file: string) => ({
    ...current,
    resolutionChanges: new Set([file]),
    metadataChanged(): never {
      throw new Error('lag');
    },
  });
  await rm(manifest);
  const deleted = graph();
  assert.ok(observedResolutions(deleted).paths.includes(manifest));
  await assert.rejects(
    verifyResolutions(
      api,
      {},
      supply(manifest),
      {graph: deleted},
      {graph: before}
    ),
    /lag/
  );
  await mkdir(closer, {recursive: true});
  await writeFile(join(closer, 'package.json'), '{}');
  const installed = graph();
  assert.ok(!observedResolutions(installed).paths.includes(manifest));
  await assert.rejects(
    verifyResolutions(
      api,
      {},
      supply(manifest),
      {graph: installed},
      {graph: before}
    ),
    /lag/
  );
  await assert.rejects(
    verifyResolutions(
      api,
      {},
      supply(join(root, 'src', 'node_modules')),
      {graph: installed},
      {graph: deleted}
    ),
    /lag/
  );
  known.mockImplementation(async () => {
    throw new Error('failed lookup');
  });
  const resolver = await api.createModuleResolver({});
  const dispose = vi.spyOn(resolver, 'dispose');
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  vi.spyOn(api, 'createModuleResolver').mockImplementation(
    async () => resolver
  );
  vi.spyOn(resolver, 'resolveModuleName').mockImplementation(async () => {
    started.resolve();
    await resume.promise;
    return {};
  });
  const failed = assert.rejects(
    verifyResolutions(
      api,
      {},
      supply(manifest),
      {graph: installed},
      {graph: before}
    ),
    /failed lookup/
  );
  try {
    await Promise.race([started.promise, failed]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(dispose.mock.calls.length, 0);
  } finally {
    resume.resolve();
  }
  await failed;
  assert.equal(dispose.mock.calls.length, 1);
  assert.equal(await session.collect(), previous);
});

test('observed program patches ordinary component edits, including a global tag map', async (t) => {
  const files = inputs();
  const source = [
    "import './shared.js';",
    'declare const html: (strings: TemplateStringsArray, ...values: unknown[]) => string;',
    'export class Card extends HTMLElement {',
    '  update(): void { if (this.count) this.clear(); }',
    '  clear(): void { this.count = 0; }',
    '  count = 1;',
    '  render() { return html`<x-input .count=${this.count}></x-input>`; }',
    '  value() { return this.count; }',
    '}',
    "declare global { interface HTMLElementTagNameMap { 'x-card': Card } }",
  ].join('\n');
  files.set(a, source);
  files.set(
    b,
    "import {Card} from './a.js'; export class Derived extends Card {} customElements.define('x-derived', Derived);"
  );
  const {session, acquire, compare, context} = await setup(t, files);
  const original = await compare();
  const oldRecords = JSON.stringify(original.components);
  const dependency = byTag(original, 'x-input');
  const initial = state(session);
  const index = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  let previousText = source;
  for (const [label, text] of [
    ['body', source.replace('if (this', 'if (!!this')],
    ['space', source.replace('this.clear();', 'this.clear();  ')],
    ['unfinished', source.replace('this.clear();', 'this.')],
    ['repair', source],
    ['comment', source.replace('count = 1;', '/** Label 😀 */\n  count = 1;')],
    ['helper', source.replace('return this.count;', "return 'new';")],
    ['signature', source.replace('count = 1;', "count = 'one';")],
    ['registration', source.replace('x-card', 'x-renamed')],
    ['undo', source],
  ] as const) {
    const current = await session.collect();
    files.set(a, text);
    const candidate = await acquire([a]);
    const program = candidate.project.program;
    const metadata = vi.spyOn(program, 'getSourceFileMetadata');
    const resolve = vi.spyOn(program, 'getResolvedModule');
    const read = vi.spyOn(program, 'getSourceFile');
    const scans = index.mock.calls.length;
    await context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          baseSnapshotId: current.snapshotId,
          previousText,
          text,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    const result = await session.collect();
    assert.equal(resolve.mock.calls.length, 0, label);
    assert.deepEqual(
      metadata.mock.calls.map((call) => call[0]),
      [a],
      label
    );
    assert.ok(
      read.mock.calls.every((call) => [a, b].includes(call[0] as string)),
      label + ' re-read unrelated files'
    );
    assert.equal(index.mock.calls.length, scans, label);
    assert.equal(state(session).graph, initial.graph, label);
    assert.equal(state(session).indexGraph, initial.indexGraph, label);
    assert.equal(state(session).recovery, initial.recovery, label);
    assert.equal(byTag(result, 'x-input'), dependency, label);
    assert.equal(JSON.stringify(original.components), oldRecords, label);
    await compare();
    previousText = text;
  }
});

test('observed program changes only the requested import edges and their reachability', async (t) => {
  const files = inputs();
  const extra = '/src/extra.ts';
  files.set(
    extra,
    `export class Extra extends HTMLElement { count = 1; }
    customElements.define('x-extra',Extra);`
  );
  const original = "import './shared.js'; import './missing.js';";
  files.set(a, original);
  const {session, context, acquire, compare} = await setup(t, files);
  const initial = await compare();
  const retained = byTag(initial, 'x-input');
  const recovery = state(session).recovery;
  const refresh = vi.spyOn(RegistrationIndex.prototype, 'refresh');
  let previousText = original;
  for (const [text, expected] of [
    [original + "export {Table as Alias} from './shared.js';", []],
    [original + "import './extra.js';", ['./extra.js']],
    [original + "import './other.js';", ['./other.js']],
    [original + "export {Button} from './button.js';", ['./button.js']],
    [original, []],
  ] as const) {
    const current = await session.collect();
    files.set(a, text);
    const candidate = await acquire([a]);
    const resolve = vi.spyOn(candidate.project.program, 'getResolvedModule');
    const metadata = vi.spyOn(
      candidate.project.program,
      'getSourceFileMetadata'
    );
    const scans = refresh.mock.calls.length;
    await context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          baseSnapshotId: current.snapshotId,
          previousText,
          text,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    const result = await session.collect();
    assert.deepEqual(
      resolve.mock.calls.map((call) => call.slice(0, 2)),
      expected.map((edge) => [a, edge]),
      text
    );
    assert.ok(
      metadata.mock.calls.every((call) =>
        [a, extra].includes(call[0] as string)
      )
    );
    assert.equal(refresh.mock.calls.length, scans, text);
    assert.equal(state(session).recovery, recovery);
    assert.equal(byTag(result, 'x-input'), retained);
    assert.equal(
      result.observedImporters?.includes(extra),
      text.includes('extra')
    );
    assert.equal(
      result.components.some((item) => item.declaration.tagName === 'x-extra'),
      text.includes('extra')
    );
    await compare();
    previousText = text;
  }
});

type Fixture = Awaited<ReturnType<typeof setup>>;

async function observe(
  fx: Fixture,
  fileName: string,
  text: string,
  metadataOverlays?: ReadonlyMap<string, string>
) {
  const {session, files, context, acquire} = fx;
  const previousText = files.get(fileName)!;
  const {snapshotId: baseSnapshotId} = await session.collect();
  files.set(fileName, text);
  const candidate = await acquire([a]);
  const {program} = candidate.project;
  const read = vi.spyOn(program, 'getSourceFile');
  const resolved = vi.spyOn(program, 'getResolvedModule');
  const metadata = vi.spyOn(program, 'getSourceFileMetadata');
  await context.refresh(
    async () => ({
      ...candidate,
      ...(metadataOverlays && {metadataOverlays}),
      documentEdit: {fileName, baseSnapshotId, previousText, text},
      assertCurrent() {},
      async validate() {},
    }),
    {observedEdit: true}
  );
  return {
    result: await session.collect(),
    reads: read.mock.calls.map((call) => call[0]),
    resolved: resolved.mock.calls,
    metadata: metadata.mock.calls.map((call) => call[0]),
  };
}

for (const move of [
  'after closure',
  'during validation',
  'before enrichment',
]) {
  test(
    'unobserved program checks the current script alias when redirected ' +
      move,
    async (t) => {
      const closed = move === 'after closure';
      const {root} = createTestProject(t.onTestFinished);
      const pkg = join(root, 'pkg');
      const other = join(root, 'other');
      const link = join(root, 'link');
      await mkdir(pkg);
      await mkdir(other);
      await symlink(other, link, 'junction');
      const file = join(pkg, 'part.js');
      const alias = join(link, 'part.js');
      await writeFile(file, 'disk');
      await writeFile(alias, 'unrelated');
      const overlays = new Map([[alias, 'buffer']]);
      const redirect = async () => {
        await rename(link, join(root, 'previous'));
        await symlink(pkg, link, 'junction');
      };
      const fx = await setup(
        t,
        inputs(),
        undefined,
        closed ? overlays : new Map()
      );
      const current = await fx.session.collect();
      const {artifacts} = state(fx.session).recovery;
      assert.equal(artifacts.read(pkg, file).status, 'read');
      if (closed) {
        // The former alias now points into the package, but is no longer open.
        await redirect();
        await fx.refresh();
        assert.equal(state(fx.session).recovery.artifacts, artifacts);
        await fx.compare();
      } else if (move === 'before enrichment') {
        await fx.context.refresh(async () => ({
          ...(await fx.acquire([a])),
          metadataOverlays: overlays,
        }));
        assert.equal(state(fx.session).recovery.artifacts, artifacts);
        const base = await fx.session.collect();
        const id = byTag(base, 'x-input').declarationEvidence.id;
        await redirect();
        await assert.rejects(fx.session.enrich([id]), {name: 'AbortError'});
        assert.equal(await fx.session.collect(), base);
      } else {
        // Opening the unrelated script is harmless until the link moves
        // between the initial check and the final admission barrier.
        await assert.rejects(
          fx.context.refresh(async () => ({
            ...(await fx.acquire([a])),
            metadataOverlays: overlays,
            validate: redirect,
            metadataChanged(): never {
              throw new Error('alias moved');
            },
          })),
          /alias moved/
        );
        assert.equal(
          (await fx.session.collect()).snapshotId,
          current.snapshotId
        );
        await fx.compare();
      }
    }
  );
}

test('observed program compares unrelated script overlays with the committed revision', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const fx = await setup(t);
  await fx.compare();
  const {artifacts} = state(fx.session).recovery;
  const file = join(root, 'component.js');
  const other = join(root, 'other.js');
  await writeFile(file, 'export {};');
  await writeFile(other, 'export {};');
  assert.equal(artifacts.read(root, file).status, 'read');

  const edit = async (changed: string, value: string) => {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    await withAnalyzerWork(work, () =>
      observe(
        fx,
        a,
        changed,
        new Map([
          [other, value],
          [a, changed],
        ])
      )
    );
    assert.equal(state(fx.session).recovery.artifacts, artifacts);
    return work.counts.physicalChecks ?? 0;
  };
  const changed = consumer.replace('bad', 'new');
  assert.equal(await edit(changed, 'first'), 1);
  assert.equal(await edit(consumer, 'first'), 0);
  assert.equal(await edit(changed, 'second'), 1);
  assert.equal(await edit(consumer, 'second'), 0);
});

test('observed program can edit contributors outside the consumer scope', async (t) => {
  const files = inputs();
  const body =
    "export class Counter extends HTMLElement { count=1; save():void { this.count++; } } customElements.define('x-counter',Counter);";
  files.set(shared, body);
  const fx = await setup(t, files);
  await fx.compare();
  const original = state(fx.session);
  const {result, metadata, resolved} = await observe(
    fx,
    shared,
    body.replace('++', '--')
  );
  assert.equal(state(fx.session).graph, original.graph);
  assert.deepEqual(metadata, [shared]);
  assert.deepEqual(resolved, []);
  assert.deepEqual(
    result.observedImporters,
    original.graph.modules.map((m) => m.fileName)
  );
  await fx.compare();
  const edit = await observe(fx, shared, body.replace('count=1', "count='x'"));
  assert.deepEqual(edit.metadata, [shared]);
  assert.deepEqual(edit.resolved, []);
  await fx.compare();
});

test('observed program tracks ambient resolution when membership changes', async (t) => {
  const files = inputs();
  const plain = "export {}; import 'optional'; import './shared.js';";
  files.set(a, plain);
  files.set(config, settings({moduleDetection: 'legacy'}));
  files.set(
    '/src/optional.ts',
    "declare module 'optional' { export const value:number; }"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  assert.ok(first.issues.some((issue) => issue.moduleSpecifier === 'optional'));
  const added = await observe(fx, a, plain + "import './optional.js';");
  assert.ok(
    !added.result.issues.some((issue) => issue.moduleSpecifier === 'optional')
  );
  await fx.compare();
  const removed = await observe(fx, a, plain);
  assert.deepEqual(removed.result.issues, first.issues);
  await fx.compare();
});

test('observed program resolves NodeNext imports according to current usage', async (t) => {
  const files = inputs();
  const root = '/src/node_modules/dual/';
  files.set(
    config,
    settings({module: 'NodeNext', moduleResolution: 'NodeNext'})
  );
  files.set(
    root + 'package.json',
    JSON.stringify({
      name: 'dual',
      version: '1.0.0',
      exports: {'.': {require: './req.cjs', import: './esm.mjs'}},
    })
  );
  files.set(root + 'req.d.cts', 'export const id: 1;');
  files.set(root + 'esm.d.mts', 'export const id: 2;');
  const left = "export {}; import 'dual';";
  const right = "export {}; void import('dual');";
  files.set(a, left);
  files.set(b, left + right);
  const fx = await setup(t, files);
  await fx.compare();
  const target = () =>
    state(fx.session).graph.modules[0].dependencies[0].resolvedFileName;
  assert.equal(target(), root + 'req.d.cts');
  for (const [text, expected] of [
    [right, 'esm.d.mts'],
    [left, 'req.d.cts'],
  ]) {
    await observe(fx, a, text);
    assert.equal(target(), root + expected);
    await fx.compare();
  }
});

test('observed program preserves package evidence when adding a local declaration', async (t) => {
  const files = inputs();
  const local = '/src/local.d.ts';
  files.set(local, 'export interface Local {}');
  const fx = await setup(t, files);
  const initial = await fx.compare();
  const recovery = state(fx.session).recovery;
  const item = byTag(initial, 'x-input');
  const {result} = await observe(
    fx,
    a,
    consumer + "import type {Local} from './local.js';"
  );
  assert.ok(
    state(fx.session).recovery === recovery,
    'reparsed unrelated packages'
  );
  assert.equal(byTag(result, 'x-input'), item);
  await fx.compare();
});

test('observed program preserves canonical registration order through import reordering', async (t) => {
  const files = inputs();
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [a]}));
  for (const [file, name] of [
    [b, 'B'],
    [shared, 'C'],
  ]) {
    files.set(
      file,
      `export class ${name} extends HTMLElement {} customElements.define('x-same',${name});`
    );
  }
  const first = "import './b.js'; import './shared.js';";
  files.set(a, first);
  const fx = await setup(t, files);
  const initial = await fx.compare();
  assert.equal(byTag(initial, 'x-same').declaration.name, 'B');
  for (const [text, expected] of [
    ["import './shared.js'; import './b.js';", 'C'],
    [first, 'B'],
  ]) {
    const {result} = await observe(fx, a, text);
    assert.equal(byTag(result, 'x-same').declaration.name, expected);
    await fx.compare();
  }
});

// The standard DOM also has a deprecated overload whose constraints exclude
// custom tags when an instantiation expression selects every generic signature.
// Supply a single, well-typed DOM overload to isolate the declaration read.
function withGenericFactory(files: Map<string, string>) {
  const options = JSON.parse(files.get(config)!);
  Object.assign(options.compilerOptions, {
    lib: ['es2022', 'dom'],
    libReplacement: true,
  });
  files.set(config, JSON.stringify(options));
  const pkg = '/src/node_modules/@typescript/lib-dom/';
  files.set(
    pkg + 'package.json',
    JSON.stringify({name: '@typescript/lib-dom', types: 'index.d.ts'})
  );
  files.set(
    pkg + 'index.d.ts',
    [
      'interface HTMLElement { readonly nodeName:string }',
      'declare var HTMLElement: {prototype:HTMLElement;new():HTMLElement};',
      'interface HTMLElementTagNameMap {}',
      'declare const document: { createElement<K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] };',
      'declare const customElements: { define(name:string, ctor: new () => HTMLElement):void };',
    ].join('\n')
  );
}

for (const [prefix, reference] of [
  ['', "HTMLElementTagNameMap['x-a']"],
  ['', "ElementTagNameMap['x-a']"],
  ['', "ReturnType<typeof document.createElement<'x-a'>>"],
  ["const make = document.createElement<'x-a'>;", 'ReturnType<typeof make>'],
] as const)
  test(
    'observed program invalidates an implicit global consumer through ' +
      reference,
    async (t) => {
      const files = inputs();
      if (reference.startsWith('ReturnType')) withGenericFactory(files);
      const api =
        "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
      files.set(a, api);
      files.set(
        b,
        prefix +
          `export class Client extends HTMLElement {
      value!: ${reference}['count'];
      number = Math.abs(-2);
    } customElements.define('x-client',Client);`
      );
      const fx = await setup(t, files);
      const first = await fx.compare();
      const id = byTag(first, 'x-client').declarationEvidence.id;
      const old = await fx.session.getMemberType(id, 'value');
      assert.equal(old?.text, 'number');
      const {result} = await observe(
        fx,
        a,
        api.replace('count=1', "count='x'")
      );
      await assert.rejects(fx.session.getTypeText(old.reference));
      assert.equal(byTag(result, 'x-input'), byTag(first, 'x-input'));
      await fx.compare();
      assert.equal(
        (await fx.session.getMemberType(id, 'value'))?.text,
        'string'
      );
    }
  );

test('observed program rechecks global and module augmentations without stale members', async (t) => {
  const files = inputs();
  files.set(a, 'export {};');
  files.set(
    b,
    "export class Client extends HTMLElement {} customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  await fx.compare();
  for (const text of [
    'export {}; declare global { interface HTMLElement { custom: number; } }',
    'export {};',
    "export {}; declare module './b.js' { interface Client { custom: string; } }",
    'export {};',
  ]) {
    await observe(fx, a, text);
    await fx.compare();
  }
});

test('observed program bounds routing and class work as unrelated consumers grow', async (t) => {
  for (const size of [1, 64]) {
    const files = inputs();
    const extra = [];
    const original =
      "import './shared.js'; export class Control extends HTMLElement { value=1; check(){return this.value===1;} } customElements.define('x-control',Control);";
    files.set(a, original);
    for (let i = 0; i < size; i++) {
      const path = '/src/side-' + i + '.ts';
      files.set(
        path,
        `import './a.js'; import './shared.js'; export class View${i} extends HTMLElement {} customElements.define('x-v-${i}',View${i});`
      );
      extra.push(path);
    }
    files.set(
      config,
      JSON.stringify({...JSON.parse(settings()), files: [...roots, ...extra]})
    );
    const fx = await setup(t, files);
    const first = await fx.compare();
    const view = byTag(first, 'x-v-0');
    for (const [text, checks] of [
      [original.replace('===1', '!==1'), 0],
      [original + "void import('./unknown.js');", 1],
      [original, 0],
    ] as const) {
      const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
      const prior = state(fx.session).project.program;
      const before = vi.spyOn(prior, 'getSourceFile').mockClear();
      const beforeMetadata = vi
        .spyOn(prior, 'getSourceFileMetadata')
        .mockClear();
      const {result, resolved, reads, metadata} = await withAnalyzerWork(
        work,
        () => observe(fx, a, text)
      );
      assert.equal(
        work.counts.sourceLookups,
        before.mock.calls.length + reads.length
      );
      assert.equal(
        work.counts.metadataChecks,
        beforeMetadata.mock.calls.length + metadata.length
      );
      assert.equal(work.counts.resolutionChecks, resolved.length);
      assert.equal(resolved.length, checks);
      assert.equal(byTag(result, 'x-v-0'), view);
      assert.ok(
        reads.every((name) => name === a),
        'read ' + reads.length + ' sources'
      );
      assert.ok(work.counts.strategyFiles! <= 1, JSON.stringify(work.counts));
      assert.ok(work.counts.exports! <= 1, JSON.stringify(work.counts));
      assert.ok(
        work.counts.graphModules! <= 6 && work.counts.graphEdges! <= 8,
        JSON.stringify(work.counts)
      );
      await fx.compare();
    }
  }
});

test('observed program removes compiled metadata from a different owner', async (t) => {
  const files = inputs();
  files.set(
    '/src/node_modules/lit/package.json',
    JSON.stringify({
      name: 'lit',
      type: 'module',
      exports: {'.': './index.d.ts', './decorators.js': './index.d.ts'},
    })
  );
  files.set(
    '/src/node_modules/lit/index.d.ts',
    'export declare class LitElement extends HTMLElement {} export declare function property(options: unknown): any;'
  );
  files.set(
    b,
    "import {LitElement} from 'lit'; export class Host extends LitElement { foo = 'value'; } customElements.define('x-host',Host);"
  );
  const prefix =
    "import {Host} from './b.js'; import {property} from 'lit/decorators.js'; declare const __decorate:any;";
  const decorated =
    prefix +
    "__decorate([property({attribute:'data-f'})],Host.prototype,'foo',void 0);";
  files.set(
    register,
    "import {Host} from './b.js'; export class Child extends Host { override foo='own' } customElements.define('x-child',Child);"
  );
  files.set(a, prefix);
  const fx = await setup(t, files);
  const names = (result: DiscoveryResult, tag: string) =>
    byTag(result, tag).declaration.attributes?.map((item) => item.name) ?? [];
  assert.ok(!names(await fx.compare(), 'x-child').includes('data-f'));
  for (const text of [decorated, prefix, decorated]) {
    await observe(fx, a, text);
    const result = await fx.compare();
    for (const tag of ['x-host', 'x-child'])
      assert.equal(names(result, tag).includes('data-f'), text === decorated);
  }
});

test('observed program separates implicit DOM consumers from unrelated users of the same declaration barrel', async (t) => {
  for (const size of [1, 64]) {
    const files = inputs();
    const source = [
      "import './shared.js';",
      'export class Card extends HTMLElement { count=1; check(){return this.count>0;} }',
      "declare global { interface HTMLElementTagNameMap { 'x-a': Card } }",
    ].join('\n');
    files.set(a, source);
    files.set(
      '/src/lookups.d.ts',
      [
        'type Tag = keyof HTMLElementTagNameMap;',
        'export declare function lookup<T extends Tag>(tag:T): HTMLElementTagNameMap[T];',
      ].join('\n')
    );
    files.set(
      '/src/barrel.d.ts',
      [
        "export * from './lookups.js';",
        "export {Input,Table} from './shared.js';",
      ].join('\n')
    );
    files.set(
      '/src/base-view.d.ts',
      [
        "import {Input} from './barrel.js';",
        'export declare class View extends Input {}',
        'declare global { interface Window { cached: View } }',
      ].join('\n')
    );
    files.set(
      b,
      [
        "import {lookup} from './barrel.js';",
        'export class Client extends HTMLElement {',
        "  picked = lookup('x-a').count;",
        "  created = document.createElement('x-a').count;",
        '}',
        "customElements.define('x-client',Client);",
      ].join('\n')
    );
    const extra = [];
    for (let i = 0; i < size; i++) {
      const path = '/src/extra-' + i + '.ts';
      files.set(
        path,
        [
          "import {View} from './base-view.js';",
          'export class Extra' +
            i +
            " extends View { limit=Math.abs(-1); check(): void { const disabled=this.hasAttribute('disabled'); } }",
          "customElements.define('x-extra-" + i + "',Extra" + i + ');',
        ].join('\n')
      );
      extra.push(path);
    }
    files.set(
      config,
      JSON.stringify({...JSON.parse(settings()), files: [...roots, ...extra]})
    );
    const fx = await setup(t, files);
    const first = await fx.compare();
    const stored = byTag(first, 'x-extra-0');
    const id = byTag(first, 'x-client').declarationEvidence.id;
    const previous = await fx.session.getMemberType(id, 'created');
    assert.equal(previous?.text, 'number');
    for (const text of [
      source.replace('>0', '>=1'),
      source.replace('count=1', "count='x'"),
      source,
    ]) {
      const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
      const {result, reads} = await withAnalyzerWork(work, () =>
        observe(fx, a, text)
      );
      assert.ok(work.counts.strategyFiles! <= 2, JSON.stringify(work.counts));
      assert.ok(work.counts.exports! <= 2, JSON.stringify(work.counts));
      assert.ok(work.counts.graphModules! <= 16, JSON.stringify(work.counts));
      assert.ok(!reads.some((name) => String(name).includes('/extra-')));
      assert.equal(byTag(result, 'x-extra-0'), stored);
      await withAnalyzerWork(work, () =>
        fx.session.enrich(
          result.components
            .filter((item) => item.declaration.tagName?.startsWith('x-extra-'))
            .map((item) => item.declarationEvidence.id)
        )
      );
      assert.equal(work.counts.enriched, 0, JSON.stringify(work.counts));
      await fx.compare();
      for (const field of ['picked', 'created']) {
        assert.equal(
          (await fx.session.getMemberType(id, field))?.text,
          text.includes("count='x'") ? 'string' : 'number'
        );
      }
    }
    await assert.rejects(fx.session.getTypeText(previous.reference));
  }
});

test('observed program retains class identity checks for computed tag map dependencies', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { base=HTMLElement; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    b,
    [
      "const Base = document.createElement('x-a').base;",
      'export class Client extends Base { value = 1; }',
      "customElements.define('x-client',Client);",
    ].join('\n')
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  assert.ok(byTag(first, 'x-client'));
  for (const text of [api.replace('base=HTMLElement', 'base=Object'), api]) {
    await observe(fx, a, text);
    await fx.compare();
  }
});

test('observed program isolates the registration of an edited class in a shared module', async (t) => {
  for (const size of [1, 64]) {
    const files = inputs();
    const card = 'export class Card extends HTMLElement { value=1; }';
    files.set(a, card);
    const calls = [
      "import {Card} from './a.js'; customElements.define('x-edit',Card);",
    ];
    for (let i = 0; i < size; i++) {
      files.set(
        '/src/item-' + i + '.ts',
        'export class Item' + i + ' extends HTMLElement { label="ok"; }'
      );
      calls.push(
        'import {Item' +
          i +
          "} from './item-" +
          i +
          ".js'; customElements.define('x-item-" +
          i +
          "',Item" +
          i +
          ');'
      );
    }
    const source = calls.join('\n') + '\nexport {};';
    files.set(register, source);
    const fx = await setup(t, files);
    const first = await fx.compare();
    const kept = byTag(first, 'x-item-0');
    const label = await fx.session.getMemberType(
      kept.declarationEvidence.id,
      'label'
    );
    assert.ok(label);
    for (const [file, text, tag] of [
      [a, card.replace('value=1', "value='new'"), 'x-edit'],
      [register, source.replace('x-edit', 'x-next'), 'x-next'],
      [register, source, 'x-edit'],
      [a, card, 'x-edit'],
    ] as const) {
      const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
      const {reads, result} = await withAnalyzerWork(work, () =>
        observe(fx, file, text)
      );
      assert.ok(work.counts.strategyFiles! <= 3, JSON.stringify(work.counts));
      assert.ok(
        work.counts.registrationChecks! <= 2,
        JSON.stringify(work.counts)
      );
      assert.ok(
        work.counts.registrationReuses! >= size,
        JSON.stringify(work.counts)
      );
      assert.ok(!reads.some((name) => String(name).includes('/item-')));
      assert.equal(byTag(result, 'x-item-0'), kept);
      assert.equal(await fx.session.getTypeText(label.reference), 'string');
      assert.ok(byTag(result, tag));
      await fx.compare();
    }
  }
});

test('observed program follows a registration redirected between untouched owners', async (t) => {
  const files = inputs();
  const link = '/src/link.ts';
  files.set(link, "export {Table as Chosen} from './shared.js';");
  files.set(
    register,
    "import {Chosen} from './link.js'; customElements.define('x-pick',Chosen);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const initial = JSON.stringify(first.components);
  for (const name of ['Input', 'Table']) {
    const {result} = await observe(
      fx,
      link,
      'export {' + name + " as Chosen} from './shared.js';"
    );
    assert.equal(
      result.components.find((item) =>
        item.registrations.some((reg) => reg.tagName === 'x-pick')
      )?.declaration.name,
      name
    );
    assert.equal(JSON.stringify(first.components), initial);
    await fx.compare();
  }
});

test('observed program reorders independent registrations of the same declaration', async (t) => {
  const files = inputs();
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [a]}));
  files.set(shared, 'export class Input extends HTMLElement { text="" }');
  for (const [path, name] of [
    [b, 'left'],
    [register, 'right'],
  ]) {
    files.set(
      path,
      "import {Input} from './shared.js'; customElements.define('x-" +
        name +
        "',Input);"
    );
  }
  const first = "import './b.js'; import './register.js';";
  files.set(a, first);
  const fx = await setup(t, files);
  const original = await fx.compare();
  assert.ok(byTag(original, 'x-left'));
  for (const [text, tag] of [
    ["import './register.js'; import './b.js';", 'x-right'],
    [first, 'x-left'],
  ]) {
    const {result} = await observe(fx, a, text);
    assert.ok(byTag(result, tag));
    assert.ok(byTag(original, 'x-left'));
    await fx.compare();
  }
});

test('observed program rebinds retained member references after a consumer alias changes', async (t) => {
  const files = inputs();
  const original = "export {Input as First} from './shared.js';";
  files.set(a, original);
  const fx = await setup(t, files);
  const first = await fx.compare();
  const entry = byTag(first, 'x-input');
  const previous = await fx.session.getMemberType(
    entry.declarationEvidence.id,
    'count'
  );
  assert.equal(previous?.text, 'number');
  const {result} = await observe(fx, a, original.replace('First', 'Second'));
  assert.ok(
    entry.consumerProvenance?.some((item) => item.exportName === 'First')
  );
  assert.ok(
    byTag(result, 'x-input').consumerProvenance?.some(
      (item) => item.exportName === 'Second'
    )
  );
  assert.equal(await fx.session.getTypeText(previous.reference), 'number');
  await fx.compare();
  await observe(
    fx,
    shared,
    files.get(shared)!.replace('count = 1', "count = 'new'")
  );
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
});

test('observed program follows a mapped type exported into the global scope', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    register,
    "export {}; declare global { type SharedCount = HTMLElementTagNameMap['x-a']['count']; }"
  );
  files.set(
    b,
    "export class Client extends HTMLElement { value!: SharedCount; } customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-client').declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'value');
  assert.equal(previous?.text, 'number');
  const {metadata, resolved} = await observe(
    fx,
    a,
    api.replace('count=1', "count='x'")
  );
  assert.deepEqual(metadata, [a]);
  assert.deepEqual(resolved, []);
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
  assert.equal((await fx.session.getMemberType(id, 'value'))?.text, 'string');
});

test('observed program uses a registry declared by a different script', async (t) => {
  const files = inputs();
  const script = '/src/registry.ts';
  files.set(script, 'const registry = new CustomElementRegistry();');
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({moduleDetection: 'legacy'})),
      files: [...roots, script],
    })
  );
  const card = 'export class Card extends HTMLElement { count=1; }';
  files.set(a, card);
  const writer =
    "import {Card} from './a.js'; registry.define('x-card', Card);";
  files.set(register, writer);
  const fx = await setup(t, files);
  const first = await fx.compare();
  assert.equal(byTag(first, 'x-card').registrations[0].scope, 'custom');
  await observe(fx, a, card.replace('count=1', 'count=2'));
  await fx.compare();
  await observe(fx, register, writer.replace('x-card', 'x-new'));
  assert.ok(byTag(await fx.compare(), 'x-new'));
});

test('observed program can invalidate a superclass selected through a static property', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { base=HTMLElement; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    b,
    "export class Holder { static Base = document.createElement('x-a').base; }"
  );
  files.set(
    register,
    "import {Holder} from './b.js'; export class Client extends Holder.Base {} customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  assert.ok(byTag(await fx.compare(), 'x-client'));
  for (const text of [api.replace('base=HTMLElement', 'base=Object'), api]) {
    await observe(fx, a, text);
    await fx.compare();
  }
});

test('observed program relocates the intermediate evidence for an imported registration', async (t) => {
  const files = inputs();
  files.set(a, 'export class Card extends HTMLElement { count=1; }');
  const start =
    "import {Card} from './a.js'; function f(): void { } customElements.define('x-card', Card);";
  files.set(register, start);
  const fx = await setup(t, files);
  const first = await fx.compare();
  const position = byTag(first, 'x-card').registrations[0].range.start;
  for (const text of [start.replace('{ }', '{   }'), start + ' // end']) {
    const {result} = await observe(fx, register, text);
    assert.equal(
      byTag(result, 'x-card').registrations[0].range.start,
      text.indexOf('customElements')
    );
    assert.equal(byTag(first, 'x-card').registrations[0].range.start, position);
    await fx.compare();
  }
});

test('observed program cannot carry JSDoc across a changed documented assignment', async (t) => {
  const files = inputs();
  const source = [
    'export class Owner extends HTMLElement {',
    '  left=0; right=0;',
    '  /** @attr data-current */',
    '  reset(): void { this.left = 0; }',
    '}',
    "customElements.define('x-owner',Owner);",
  ].join('\n');
  files.set(a, source);
  const fx = await setup(t, files);
  await fx.compare();
  await observe(fx, a, source.replace('this.left', 'this.right'));
  await fx.compare();
});

test('observed program checks the effects of an input reachable only through a reference directive', async (t) => {
  const files = inputs();
  const path = '/src/globals.ts';
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({moduleDetection: 'legacy'})),
      files: [a],
    })
  );
  files.set(
    a,
    [
      '/// <reference path="./globals.ts" />',
      'export class Client extends HTMLElement { value!: SharedCount; }',
      "customElements.define('x-client',Client);",
    ].join('\n')
  );
  files.set(path, 'type SharedCount=number;');
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-client').declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'value');
  assert.equal(previous?.text, 'number');
  await observe(
    fx,
    path,
    'type SharedCount=string; interface HTMLElement { extra:number; }'
  );
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
  assert.equal((await fx.session.getMemberType(id, 'extra'))?.text, 'number');
});

test('observed program follows a transitive mapped type published into a global alias', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    '/src/type-query.d.ts',
    "export type Current = HTMLElementTagNameMap['x-a']['count'];"
  );
  files.set(
    register,
    "import type {Current} from './type-query.js'; declare global { type SharedCount = Current; }"
  );
  files.set(
    b,
    "export class Client extends HTMLElement { value!: SharedCount; } customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-client').declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'value');
  assert.equal(previous?.text, 'number');
  const {metadata, resolved} = await observe(
    fx,
    a,
    api.replace('count=1', "count='x'")
  );
  assert.deepEqual(metadata, [a]);
  assert.deepEqual(resolved, []);
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
  assert.equal((await fx.session.getMemberType(id, 'value'))?.text, 'string');
});

test('observed program keeps an undocumented local assignment within the method', async (t) => {
  const files = inputs();
  const source = [
    'export class Owner extends HTMLElement {',
    '  left=0; right=0;',
    '  reset(): void { this.left = 0; }',
    '}',
    "customElements.define('x-owner',Owner);",
  ].join('\n');
  files.set(a, source);
  const fx = await setup(t, files);
  await fx.compare();
  const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
  await withAnalyzerWork(work, () =>
    observe(fx, a, source.replace('this.left', 'this.right'))
  );
  assert.equal(work.counts.strategyFiles, 0, JSON.stringify(work.counts));
  await fx.compare();
});

test('observed program relabels a registration without rechecking an unrelated global consumer', async (t) => {
  const files = inputs();
  files.set(a, 'export class Card extends HTMLElement {count=1;}');
  files.set(
    b,
    "import type {Card} from './a.js'; declare global {interface Window {activeCard?:Card}}"
  );
  const source =
    "import {Card} from './a.js'; customElements.define('x-card',Card);";
  files.set(register, source);
  const fx = await setup(t, files);
  const before = await fx.compare();
  const {result, reads} = await observe(
    fx,
    register,
    source.replace('x-card', 'x-next')
  );
  assert.ok(byTag(result, 'x-next'));
  assert.equal(byTag(result, 'x-input'), byTag(before, 'x-input'));
  assert.ok(!reads.includes(b), JSON.stringify(reads));
  await fx.compare();
});

test('observed program keeps an open consumer reachable only via a reference directive', async (t) => {
  const files = inputs();
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [a]}));
  const root = '/// <reference path="./b.ts" />\nexport {};\n';
  files.set(a, root + "import './shared.js';");
  files.set(b, "import './shared.js';");
  const fx = await setup(t, files);
  const scope = [a, b];
  const initial = await fx.refresh(scope);
  const previousText = files.get(a)!;
  files.set(a, root);
  const candidate = await fx.acquire(scope);
  await fx.context.refresh(
    async () => ({
      ...candidate,
      documentEdit: {
        fileName: a,
        baseSnapshotId: initial.snapshotId,
        previousText,
        text: root,
      },
      assertCurrent() {},
      async validate() {},
    }),
    {observedEdit: true}
  );
  await fx.compare(scope);
});

test('observed program distinguishes explicit resolution modes of inline import types', async (t) => {
  const files = inputs();
  const root = '/src/node_modules/dual/';
  files.set(
    config,
    settings({module: 'NodeNext', moduleResolution: 'NodeNext'})
  );
  files.set(
    root + 'package.json',
    JSON.stringify({
      name: 'dual',
      version: '1.0.0',
      exports: {'.': {require: './req.cjs', import: './esm.mjs'}},
    })
  );
  files.set(root + 'req.d.cts', 'export type Value=1;');
  files.set(root + 'esm.d.mts', 'export type Value=2;');
  const usage = (mode: string) =>
    "export type Picked = import('dual', {with: {'resolution-mode':'" +
    mode +
    "'}}).Value;";
  files.set(a, usage('import'));
  files.set(b, "import 'dual'; void import('dual');");
  const fx = await setup(t, files);
  await fx.compare();
  const target = () =>
    state(fx.session).graph.modules[0].dependencies[0].resolvedFileName;
  assert.equal(target(), root + 'esm.d.mts');
  for (const mode of ['require', 'import']) {
    await observe(fx, a, usage(mode));
    assert.equal(
      target(),
      root + (mode === 'require' ? 'req.d.cts' : 'esm.d.mts')
    );
    await fx.compare();
  }
});

test('observed program retains NodeNext static resolution mode for a local implementation edit', async (t) => {
  const files = inputs();
  const root = '/src/node_modules/dual/';
  files.set(
    config,
    settings({module: 'NodeNext', moduleResolution: 'NodeNext'})
  );
  files.set(
    root + 'package.json',
    JSON.stringify({
      name: 'dual',
      version: '1.0.0',
      exports: {'.': {require: './req.cjs', import: './esm.mjs'}},
    })
  );
  files.set(root + 'req.d.cts', 'export const id: 1;');
  files.set(root + 'esm.d.mts', 'export const id: 2;');
  const source = "import 'dual'; export function f(): void { const q = 1; }";
  files.set(a, source);
  const fx = await setup(t, files);
  await fx.compare();
  const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
  const {resolved} = await withAnalyzerWork(work, () =>
    observe(fx, a, source.replace('= 1', '= 2'))
  );
  assert.deepEqual(resolved, []);
  assert.equal(work.counts.strategyFiles, 0, JSON.stringify(work.counts));
  await fx.compare();
});

test('observed program refreshes an existing export when only the active package hint changes', async (t) => {
  const files = inputs();
  const root = '/src/node_modules/controls/';
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [b, a]}));
  files.set(
    root + 'package.json',
    JSON.stringify({
      name: 'controls',
      version: '1.0.0',
      types: 'dist/index.d.ts',
    })
  );
  files.set(
    root + 'dist/index.d.ts',
    [
      'export declare class Control extends HTMLElement {count:number;}',
      "declare global { interface HTMLElementTagNameMap {'x-control': Control} }",
    ].join('\n')
  );
  files.set(b, "import 'controls';");
  files.set(a, "import 'controls';");
  // Exercise an optional result field independently of the compiler's
  // current habit of reporting a package ID for both of these paths.
  const fx = await setup(t, files, (program) => {
    const resolve = program.getResolvedModule.bind(program);
    vi.spyOn(program, 'getResolvedModule').mockImplementation(
      async (...args: Parameters<typeof resolve>) => {
        const result = await resolve(...args);
        if (!result || args[0] !== a || !args[1].startsWith('.')) return result;
        const copy = {...result};
        delete copy.packageId;
        return copy;
      }
    );
  });
  const first = await fx.compare();
  const card = byTag(first, 'x-control');
  assert.equal(card.consumerProvenance?.[0].package?.version, '1.0.0');
  await observe(fx, a, "import './node_modules/controls/dist/index.js';");
  assert.equal(state(fx.session).graph.modules[1].packageVersion, undefined);
  await fx.compare();
});

test('observed program preserves package observations across a binding-only import change', async (t) => {
  const files = inputs();
  const root = '/src/node_modules/controls/';
  files.set(
    root + 'package.json',
    JSON.stringify({name: 'controls', version: '1.0.0', types: 'index.d.ts'})
  );
  files.set(
    root + 'index.d.ts',
    'export declare class Control extends HTMLElement {}'
  );
  vi.spyOn(SessionConfiguration.prototype, 'fileExists').mockImplementation(
    (file: string) => files.has(file)
  );
  files.set(a, "import 'controls';");
  const fx = await setup(t, files);
  const old = await fx.compare();
  const recovery = state(fx.session).recovery;
  assert.ok(
    state(fx.session).graph.modules[0].dependencies[0].resolutionInputs?.length
  );
  const {result} = await observe(fx, a, "import {Control} from 'controls';");
  assert.ok(recovery === state(fx.session).recovery);
  assert.equal(byTag(old, 'x-input'), byTag(result, 'x-input'));
  await fx.compare();
});

test('manifest refresh reuses observed runtime imports across semantic edits and undo', async (t) => {
  const files = inputs();
  const source = `import {Base} from './base.js';
import './shared.js';
export class Demo extends Base {
  expanded = false;
  caption = '';
  reset(): void { if (this.expanded) this.caption = ''; }
  select() { if (this.caption) return 1; return 0; }
  clear(): void { this.reset(); }
  render() { return html\`<x-input></x-input>\`; }
}
customElements.define('x-demo', Demo);`;
  files.set(a, source);
  const fx = await setup(t, files);
  const preload = () =>
    collectManifestDocumentation(fx.context.supplied!.project, a, new Map());
  let previous = await fx.session.collect();
  const cold = vi.spyOn(
    fx.context.supplied!.project.program,
    'getResolvedModule'
  );
  assert.equal(await preload(), undefined);
  assert.deepEqual(
    cold.mock.calls.map(([, name]) => name),
    ['./base.js', './shared.js']
  );

  for (const [from, to] of [
    ['<x-input>', '<x-inpu>'],
    ['if (this.expanded)', 'if (!this.expanded)'],
    ['if (this.caption)', 'if (!this.caption)'],
    ['expanded = false', 'expanded = 1'],
    ['this.reset();', 'this.'],
  ]) {
    for (const text of [source.replace(from, to), source]) {
      const {result, resolved} = await observe(fx, a, text);
      assert.notEqual(result.snapshotId, previous.snapshotId);
      previous = result;
      await preload();
      assert.deepEqual(resolved, [], text === source ? 'undo ' + from : to);
      const {id} = byTag(result, 'x-demo').declarationEvidence;
      await fx.session.enrich([id]);
      const type = await fx.session.getMemberType(id, 'expanded');
      assert.equal(
        type?.text,
        text.includes('expanded = 1') ? 'number' : 'boolean'
      );
    }
  }

  // An unobserved refresh breaks continuity even if the buffer is identical.
  await fx.refresh();
  const afterGap = vi.spyOn(
    fx.context.supplied!.project.program,
    'getResolvedModule'
  );
  await preload();
  assert.deepEqual(
    afterGap.mock.calls.map(([, name]) => name),
    ['./base.js', './shared.js']
  );
});

test('manifest refresh retries unresolved and pending imports on the current program', async (t) => {
  const files = inputs();
  const source =
    "import './shared.js'; import './missing.js'; export const value = 0;";
  files.set(a, source);
  const fx = await setup(t, files);
  await fx.session.collect();
  const preload = () =>
    collectManifestDocumentation(fx.context.supplied!.project, a, new Map());
  const entered = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();
  const {program} = fx.context.supplied!.project;
  const original = await program.getResolvedModule(
    a,
    './shared.js',
    ModuleKind.ESNext
  );
  assert.ok(original);
  vi.spyOn(program, 'getResolvedModule').mockImplementationOnce(async () => {
    entered.resolve();
    await pending.promise;
    return original;
  });
  const initial = preload();
  await entered.promise;
  const changed = await observe(fx, a, source.replace('0;', '1;'));
  pending.resolve();
  await initial;
  await preload();
  assert.deepEqual(
    changed.resolved.map(([, name]) => name),
    ['./shared.js', './missing.js']
  );

  const undo = await observe(fx, a, source);
  await preload();
  assert.deepEqual(
    undo.resolved.map(([, name]) => name),
    ['./missing.js']
  );
});

test('observed program resolves only one new specifier in a large importer', async (t) => {
  for (const size of [4, 256]) {
    const files = inputs();
    const source = Array.from(
      {length: size},
      (_, i) => "import 'absent-" + i + "';"
    ).join('\n');
    files.set(a, source);
    const fx = await setup(t, files);
    const first = await fx.session.collect();
    const text = source + "\nimport 'one-more';";
    files.set(a, text);
    const candidate = await fx.acquire([a]);
    const modes = vi.spyOn(
      candidate.project.program,
      'getModeForUsageLocation'
    );
    const resolutions = vi.spyOn(
      candidate.project.program,
      'getResolvedModule'
    );
    await fx.context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          baseSnapshotId: first.snapshotId,
          previousText: source,
          text,
        },
        assertCurrent() {},
        async validate() {},
      }),
      {observedEdit: true}
    );
    await fx.session.collect();
    assert.equal(resolutions.mock.calls.length, 1);
    assert.ok(modes.mock.calls.length <= 1, String(modes.mock.calls.length));
    await fx.compare();
  }
});

test('observed program counts only current resolution fallbacks when reusing an active graph', async (t) => {
  const files = inputs();
  files.set(a, "import './not-found.js'; export {};");
  files.set(b, 'export function f(): void { const q = 1; }');
  const fx = await setup(t, files);
  await fx.context.refresh(async () => ({
    ...(await fx.acquire([a])),
    collectTiming: true,
  }));
  const first = await fx.session.collect();
  assert.ok(first.moduleResolutionFallbackCount! > 0);
  for (const text of [
    'export function f(): void { const q = 2; }',
    "import './shared.js'; export function f(): void { const q = 2; }",
  ]) {
    const {result} = await observe(fx, b, text);
    assert.equal(result.moduleResolutionFallbackCount, 0);
    assert.deepEqual(result.issues, first.issues);
  }
});

test('resolution subscriptions retain exact paths across case changes and the last removal', () => {
  function graph(...entries: (string | undefined)[]) {
    return {
      rootFiles: [a, b],
      unresolvedModules: [],
      modules: entries.map((name, i) => ({
        fileName: [a, b][i],
        provenance: [],
        dependencies: name
          ? [
              {
                moduleSpecifier: './pkg',
                resolutionMode: undefined,
                resolutionInputs: ['/src/' + name + '/package.json'],
              },
            ]
          : [],
      })),
    };
  }
  let previous = graph('Foo', 'Foo');
  for (const current of [
    graph('foo', 'Foo'),
    graph('foo', 'foo'),
    graph('Foo', undefined),
    graph(undefined, undefined),
  ]) {
    const patch = updateResolutions(previous, current, [a, b]);
    const fresh = observedResolutions(structuredClone(current));
    assert.deepEqual(new Set(patch.paths), new Set(fresh.paths));
    previous = current;
  }
});

test('observed program verifies a package route to the same physical workspace file', async (t) => {
  const files = inputs();
  const leaf = '/src/widgets/local.ts';
  const widget = '/src/widgets/widget.ts';
  const local = "import './widgets/widget.js';";
  const declared = "import 'widget';";
  files.set(config, settings({paths: {widget: ['./widgets/widget.ts']}}));
  files.set(a, local);
  files.set(widget, "import './local.js'; export {};");
  files.set(leaf, 'export const label = "ok";');
  // Simulate the canonical program changing these flags after a workspace
  // link replaces a relative import. No path is added to the program.
  const fx = await setup(t, files, (program) => {
    const external = files.get(a) === declared;
    const isExternal = program.isSourceFileFromExternalLibrary.bind(program);
    vi.spyOn(program, 'isSourceFileFromExternalLibrary').mockImplementation(
      async (file: Parameters<typeof isExternal>[0]) =>
        [widget, leaf].includes(file.fileName) ? external : isExternal(file)
    );
    const metadata = program.getSourceFileMetadata.bind(program);
    const resolve = program.getResolvedModule.bind(program);
    vi.spyOn(program, 'getResolvedModule').mockImplementation(
      async (...args: Parameters<typeof resolve>) => {
        const result = await resolve(...args);
        return result && args[1] === 'widget'
          ? {
              ...result,
              isExternalLibraryImport: true,
              originalPath: '/src/node_modules/widget/widget.ts',
            }
          : result;
      }
    );
    vi.spyOn(program, 'getSourceFileMetadata').mockImplementation(
      async (...args: Parameters<typeof metadata>) => {
        const result = await metadata(...args);
        return result && [widget, leaf].includes(String(args[0]))
          ? {...result, isFromExternalLibrary: external}
          : result;
      }
    );
  });
  assert.equal(fx.session.isProjectSourceFile(widget), true);
  for (const text of [declared, local]) {
    const {metadata} = await observe(fx, a, text);
    assert.equal(fx.session.isProjectSourceFile(widget), text === local);
    assert.equal(fx.session.isProjectSourceFile(leaf), text === local);
    assert.deepEqual(new Set(metadata), new Set([a, widget, leaf]));
    await fx.compare();
  }
  const scope = [a, widget];
  const initial = await fx.refresh(scope);
  files.set(a, declared);
  const candidate = await fx.acquire(scope);
  await assert.rejects(
    fx.context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          baseSnapshotId: initial.snapshotId,
          previousText: local,
          text: declared,
        },
        async validate() {},
        assertCurrent() {},
      }),
      {observedEdit: true}
    ),
    /requires a project source file/
  );
  assert.equal(await fx.session.collect(), initial);
  await assert.rejects(fx.refresh(scope), /requires a project source file/);
  await fx.refresh();
  await fx.compare();
});

test('observed program distinguishes a declaration lookup from an empty global augmentation', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    '/src/type-query.d.ts',
    "export type Current = HTMLElementTagNameMap['x-a']['count'];"
  );
  files.set(
    '/src/support.d.ts',
    [
      "export type Alias=import('./type-query.js').Current;",
      'declare global { namespace Checks { interface Matchers<R,T> {} } }',
    ].join('\n')
  );
  files.set(
    b,
    "import type {Alias} from './support.js'; export class Client extends HTMLElement { value!: Alias; } customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-client').declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'value');
  assert.equal(previous?.text, 'number');
  const {result, reads} = await observe(
    fx,
    a,
    api.replace('count=1', "count='x'")
  );
  assert.equal(byTag(result, 'x-input'), byTag(first, 'x-input'));
  assert.ok(!reads.includes(shared));
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
  assert.equal((await fx.session.getMemberType(id, 'value'))?.text, 'string');
});

test('observed program follows a mapped type through a declaration and global signature', async (t) => {
  const files = inputs();
  const api =
    "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
  files.set(a, api);
  files.set(
    '/src/type-query.d.ts',
    "export type Current = HTMLElementTagNameMap['x-a']['count'];"
  );
  files.set(
    '/src/support.d.ts',
    [
      "import {Current as Count} from './type-query.js';",
      'type Internal=Count;',
      'declare global { namespace Checks { interface Matchers<R,T> {value:Internal} } }',
    ].join('\n')
  );
  files.set(register, "import './support.js';");
  files.set(
    b,
    "export class Client extends HTMLElement { value!: Checks.Matchers<string,string>['value']; } customElements.define('x-client',Client);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-client').declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'value');
  assert.equal(previous?.text, 'number');
  await observe(fx, a, api.replace('count=1', "count='x'"));
  await assert.rejects(fx.session.getTypeText(previous.reference));
  await fx.compare();
  assert.equal((await fx.session.getMemberType(id, 'value'))?.text, 'string');
});

test('observed program shifts existing declarations without re-enrichment on side-effect import edits', async (t) => {
  const files = inputs();
  const extra = '/src/optional.ts';
  files.set(
    extra,
    "export class Option extends HTMLElement {} customElements.define('x-option',Option);"
  );
  const source = [
    "import {Input} from './shared.js';",
    '/** @fires ready */',
    'export class Card extends Input {',
    '  /** @attr caption */',
    '  caption = "😀";',
    '  run():void { this.count++; }',
    '}',
    "customElements.define('x-card', Card);",
    "declare global { interface HTMLElementTagNameMap {'x-card':Card} }",
  ].join('\n');
  files.set(a, source);
  files.set(
    b,
    "import {Card} from './a.js'; export class Detail extends Card {} customElements.define('x-detail',Detail);"
  );
  const fx = await setup(t, files);
  const first = await fx.compare();
  const snapshot = JSON.stringify(first.components);
  const original = byTag(first, 'x-card');
  const previous = await fx.session.getMemberType(
    original.declarationEvidence.id,
    'caption'
  );
  assert.equal(previous?.text, 'string');
  const existing = "import './register.js';\n";
  const added = "import './optional.js';\n";
  const missing = "import './missing.js';\n";
  for (const [prefix, resolutions, scans] of [
    [existing, 1, 0],
    [existing + added, 1, 1],
    [missing + existing + added, 1, 0],
    [added, 0, 0],
    ['', 0, 0],
  ] as const) {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    const {result, resolved} = await withAnalyzerWork(work, () =>
      observe(fx, a, prefix + source)
    );
    assert.equal(resolved.length, resolutions);
    const card = byTag(result, 'x-card');
    const detail = byTag(result, 'x-detail');
    assert.equal(
      card.declarationEvidence.range.start,
      original.declarationEvidence.range.start + prefix.length
    );
    assert.equal(byTag(result, 'x-input'), byTag(first, 'x-input'));
    assert.equal(
      result.components.some((item) => item.declaration.tagName === 'x-option'),
      prefix.includes('optional')
    );
    assert.equal(
      result.issues.some((issue) => issue.moduleSpecifier === './missing.js'),
      prefix.includes('missing')
    );
    await withAnalyzerWork(work, () =>
      fx.session.enrich([
        card.declarationEvidence.id,
        detail.declarationEvidence.id,
      ])
    );
    assert.equal(work.counts.enriched, 0, JSON.stringify(work.counts));
    assert.equal(work.counts.strategyFiles, scans, JSON.stringify(work.counts));
    assert.equal(
      (await fx.session.getMemberType(card.declarationEvidence.id, 'caption'))
        ?.text,
      'string'
    );
    await fx.compare();
    assert.equal(JSON.stringify(first.components), snapshot);
  }
  await assert.rejects(fx.session.getTypeText(previous.reference));
});

test('observed program treats new side effects and local bindings as possible semantic changes', async (t) => {
  const files = inputs();
  const source = [
    'export class Card extends HTMLElement { count=location; }',
    "customElements.define('x-card',Card);",
  ].join('\n');
  files.set(a, source);
  files.set(
    '/src/optional.ts',
    'export {}; declare global {interface HTMLElement { active?: boolean }}'
  );
  files.set('/src/names.ts', 'export const location=1;');
  const fx = await setup(t, files);
  const first = await fx.compare();
  const id = byTag(first, 'x-card').declarationEvidence.id;
  for (const [prefix, expected] of [
    ["import './optional.js';\n", 'Location'],
    ["import {location} from './names.js';\n", 'number'],
    ["import './names.js';\n", 'Location'],
    ["import './optional.js';\n", 'Location'],
    ['', 'Location'],
  ]) {
    await observe(fx, a, prefix + source);
    await fx.compare();
    assert.equal((await fx.session.getMemberType(id, 'count'))?.text, expected);
    assert.equal(
      !!(await fx.session.getMemberType(id, 'active')),
      prefix.includes('optional')
    );
  }
});

test('observed program compares mixed member order after equal-length Unicode edits', async (t) => {
  const files = inputs();
  const body = [
    "import {Input} from './shared.js';",
    'export class Card extends Input {',
    '  update():void { void "aaaaaaaaaaaaaaaaaaaa"; }',
    '  caption = 1;',
    '}',
    "customElements.define('x-card', Card);",
  ].join('\n');
  // Put the inherited declaration between the two possible byte offsets.
  files.set(
    shared,
    [
      'export class Input extends HTMLElement {',
      ' '.repeat(94) + 'rank = 0;',
      '}',
    ].join('\n')
  );
  files.set(a, body);
  const fx = await setup(t, files);
  const first = await fx.compare();
  const original = JSON.stringify(first.components);
  for (const text of [body.replace('a'.repeat(20), '字'.repeat(20)), body]) {
    assert.equal(text.length, body.length);
    await observe(fx, a, text);
    await fx.compare();
  }
  assert.equal(JSON.stringify(first.components), original);
});

for (const placement of ['last private method', 'inherited method']) {
  test(
    'observed program checks mixed member order after editing the ' + placement,
    async (t) => {
      const files = inputs();
      const inherited = placement === 'inherited method';
      const method = 'update():void { void "' + 'a'.repeat(20) + '"; }';
      const body = [
        "import {Input} from './shared.js';",
        'export class Card extends Input {',
        ' '.repeat(inherited ? 95 : 2) + 'caption=1;',
        ...(inherited ? [] : ['  private ' + method]),
        '}',
        "customElements.define('x-card', Card);",
        'function unrelated():void { void 0; }',
      ].join('\n');
      const parent = [
        'export class Input extends HTMLElement {',
        ' '.repeat(inherited ? 2 : 105) + 'rank = 0;',
        ...(inherited ? ['  ' + method] : []),
        '}',
      ].join('\n');
      files.set(a, body);
      files.set(shared, parent);
      const fx = await setup(t, files);
      await fx.compare();
      const source = inherited ? parent : body;
      for (const [file, text, checks] of [
        [
          inherited ? shared : a,
          source.replace('a'.repeat(20), 'b'.repeat(20)),
          0,
        ],
        [
          inherited ? shared : a,
          source.replace('a'.repeat(20), 'c'.repeat(300)),
          1,
        ],
        [inherited ? shared : a, source, 1],
        [a, body.replace('void 0;', 'void 1234;'), 0],
      ] as const) {
        const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
        await withAnalyzerWork(work, () => observe(fx, file, text));
        assert.equal(
          work.counts.memberOrderChecks,
          checks,
          JSON.stringify(work.counts)
        );
        assert.equal(work.counts.classCollections, 0);
        assert.equal(work.counts.strategyFiles, 0);
        await fx.compare();
      }
    }
  );
}

test('observed program checks mixed order when bare imports exchange encoded widths across a class', async (t) => {
  const files = inputs();
  const top = "import './" + 'a'.repeat(60) + ".js';";
  const bottom = "import './" + '字'.repeat(60) + ".js';";
  const source = (before: string, after: string) =>
    [
      "import {Input} from './shared.js';",
      before,
      'export class Card extends Input { update():void {} caption = 1; }',
      "customElements.define('x-card', Card);",
      after,
    ].join('\n');
  const body = source(top, bottom);
  const swapped = source(bottom, top);
  assert.equal(body.length, swapped.length);
  assert.equal(Buffer.byteLength(body), Buffer.byteLength(swapped));
  files.set(a, body);
  files.set(
    shared,
    ' '.repeat(94) + 'export class Input extends HTMLElement { rank=0; }'
  );
  const fx = await setup(t, files);
  await fx.compare();
  for (const text of [swapped, body]) {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    await withAnalyzerWork(work, () => observe(fx, a, text));
    await fx.compare();
    assert.equal(work.counts.memberOrderChecks, 1, JSON.stringify(work.counts));
    assert.equal(work.counts.classCollections, 0);
  }
});

test('observed program retains mixed order through a private edit after the inherited fields', async (t) => {
  const files = inputs();
  const parent =
    'export class Parent extends HTMLElement { rank = 0; title=""; private act():void { void 0; } }';
  files.set(
    a,
    [
      "import {Input} from './shared.js';",
      'export class Card extends Input { caption=1; check(): string {return ""; } }',
      "customElements.define('x-card', Card);",
    ].join('\n')
  );
  files.set(
    shared,
    "import {Parent} from './base.js'; export class Input extends Parent { weight=1; }"
  );
  files.set(base, parent);
  const fx = await setup(t, files);
  await fx.compare();
  for (const text of [
    parent.replace('void 0;', 'void "' + 'a'.repeat(240) + '";'),
    parent,
  ]) {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    await withAnalyzerWork(work, () => observe(fx, base, text));
    await fx.compare();
    assert.equal(work.counts.memberOrderChecks, 0, JSON.stringify(work.counts));
  }
});

test('observed program keeps current inherited order across a method shift and import undo', async (t) => {
  const files = inputs();
  const body = [
    "import {Input} from './shared.js';",
    'export class Card extends Input {',
    '  update():void { this.count++; }',
    '  /** @attr caption */',
    '  caption = "😀";',
    '  /** @attr aria-current */',
    '  level = 1;',
    '}',
    "customElements.define('x-card', Card);",
  ].join('\n');
  files.set(a, body);
  const fx = await setup(t, files);
  const first = await fx.compare();
  const original = JSON.stringify(first.components);
  for (const [text, resolves] of [
    [body.replace('this.count++;', ' '.repeat(124) + 'this.count++;'), 0],
    [body, 0],
    [
      body.replace(
        'this.count++;',
        "void import('./absent.js'); this.count++;"
      ),
      1,
    ],
    [body, 0],
  ] as const) {
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    const {result} = await withAnalyzerWork(work, () => observe(fx, a, text));
    const card = byTag(result, 'x-card');
    await withAnalyzerWork(work, () =>
      fx.session.enrich([card.declarationEvidence.id])
    );
    assert.equal(work.counts.resolutionChecks, resolves);
    assert.equal(work.counts.enriched, 0, JSON.stringify(work.counts));
    assert.equal(work.counts.strategyFiles, 0, JSON.stringify(work.counts));
    assert.equal(work.counts.memberOrderChecks, 1, JSON.stringify(work.counts));
    assert.equal(JSON.stringify(first.components), original);
    await fx.compare();
  }
});

for (const form of ['export * as Types', 'export type * as Types']) {
  test('observed program forwards a mapped type through ' + form, async (t) => {
    const files = inputs();
    const api =
      "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
    files.set(a, api);
    files.set(
      '/src/type-query.d.ts',
      "export type Current = HTMLElementTagNameMap['x-a']['count'];"
    );
    files.set('/src/support.d.ts', form + " from './type-query.js';");
    files.set(
      b,
      "import type {Types} from './support.js'; export class Client extends HTMLElement { value!: Types.Current; } customElements.define('x-client',Client);"
    );
    const fx = await setup(t, files);
    const first = await fx.compare();
    const id = byTag(first, 'x-client').declarationEvidence.id;
    const previous = await fx.session.getMemberType(id, 'value');
    assert.equal(previous?.text, 'number');
    await observe(fx, a, api.replace('count=1', "count='x'"));
    await assert.rejects(fx.session.getTypeText(previous.reference));
    await fx.compare();
    assert.equal((await fx.session.getMemberType(id, 'value'))?.text, 'string');
  });
}

for (const expression of [
  "HTMLElementTagNameMap['x-a']['count']",
  "import('./a.js').Card['count']",
  "import('./type-query.js').Current",
]) {
  test(
    'observed program follows a JS documentation type ' + expression,
    async (t) => {
      const files = inputs();
      const client = '/src/client.js';
      files.set(
        config,
        JSON.stringify({
          ...JSON.parse(settings({allowJs: true, checkJs: true})),
          files: [...roots, client],
        })
      );
      const api =
        "export class Card extends HTMLElement { count=1; } declare global { interface HTMLElementTagNameMap { 'x-a':Card } }";
      files.set(a, api);
      files.set(
        '/src/type-query.d.ts',
        "export type Current = HTMLElementTagNameMap['x-a']['count'];"
      );
      files.set(
        client,
        [
          'export class Client extends HTMLElement {',
          '  /** @type {' + expression + '} */',
          '  value;',
          '}',
          "customElements.define('x-client',Client);",
        ].join('\n')
      );
      const fx = await setup(t, files);
      const first = await fx.compare();
      const id = byTag(first, 'x-client').declarationEvidence.id;
      const previous = await fx.session.getMemberType(id, 'value');
      assert.equal(previous?.text, 'number');
      await observe(fx, a, api.replace('count=1', "count='x'"));
      await assert.rejects(fx.session.getTypeText(previous.reference));
      await fx.compare();
      assert.equal(
        (await fx.session.getMemberType(id, 'value'))?.text,
        'string'
      );
    }
  );
}

for (const tag of ['@tagname x-card', '@ignore']) {
  test(
    'observed program respects leading and trailing ' +
      tag +
      ' on import shift',
    async (t) => {
      const files = inputs();
      const declaration =
        '/** ' +
        tag +
        ' */\nexport class Card extends HTMLElement {}' +
        (tag === '@ignore' ? "\ncustomElements.define('x-card', Card);" : '');
      const before = "import './shared.js'; " + declaration;
      const after =
        "import './shared.js'; import './register.js';\n" + declaration;
      files.set(a, before);
      const fx = await setup(t, files);
      const first = await fx.compare();
      const has = (result: DiscoveryResult) =>
        result.components.some((item) => item.declaration.tagName === 'x-card');
      for (const text of [after, before]) {
        const {result} = await observe(fx, a, text);
        await fx.compare();
        if (tag !== '@ignore')
          assert.equal(has(result), text === before ? has(first) : !has(first));
      }
    }
  );
}

for (const observed of [true, false])
  test(
    (observed ? 'observed' : 'unobserved') +
      ' program rechecks effective overloads when only bare imports move',
    async (t) => {
      const files = inputs();
      files.set(
        config,
        JSON.stringify({...JSON.parse(settings()), files: [a]})
      );
      const firstImports =
        "import './one.js'; import './two.js'; import './b.js';";
      const reversed = "import './two.js'; import './one.js'; import './b.js';";
      files.set(a, firstImports);
      files.set(
        '/src/one.ts',
        'export {}; declare global {interface Window { read(n:number): number }}'
      );
      files.set(
        '/src/two.ts',
        'export {}; declare global {interface Window { read(n:number): string }}'
      );
      files.set(
        b,
        "export class Client extends HTMLElement { value=window.read(1); } customElements.define('x-client',Client);"
      );
      const fx = await setup(t, files);
      const first = await fx.compare();
      const id = byTag(first, 'x-client').declarationEvidence.id;
      const before = await fx.session.getMemberType(id, 'value');
      assert.ok(before);
      for (const text of [reversed, firstImports]) {
        const previous = await fx.session.getMemberType(id, 'value');
        if (observed) await observe(fx, a, text);
        else {
          fx.files.set(a, text);
          await fx.refresh();
        }
        await fx.compare();
        const value = await fx.session.getMemberType(id, 'value');
        assert.notEqual(value?.text, previous?.text);
        await assert.rejects(fx.session.getTypeText(previous!.reference));
      }
    }
  );

for (const source of ['directive', 'umd'] as const)
  for (const kind of ['map', 'import'] as const) {
    test(
      'observed program respects global aliases from ' +
        source +
        ' via ' +
        kind,
      async (t) => {
        const files = inputs();
        const path = '/src/aliases.d.ts';
        const api =
          'export class Card extends HTMLElement { count=1; }' +
          (kind === 'map'
            ? " declare global { interface HTMLElementTagNameMap { 'x-a':Card } }"
            : '');
        const alias =
          kind === 'map'
            ? "HTMLElementTagNameMap['x-a']['count']"
            : "import('./a.js').Card['count']";
        const umd = source === 'umd';
        files.set(
          config,
          JSON.stringify({
            ...JSON.parse(
              settings({moduleDetection: 'legacy', allowUmdGlobalAccess: true})
            ),
            files: [a, b],
          })
        );
        files.set(a, api);
        files.set(
          path,
          (umd ? 'export as namespace DOMTypes; export ' : '') +
            'type SharedCount=' +
            alias +
            ';'
        );
        files.set(
          b,
          [
            umd
              ? "import './aliases.js';"
              : '/// <reference path="./aliases.d.ts" />',
            'export class Client extends HTMLElement { value!: ' +
              (umd ? 'DOMTypes.' : '') +
              'SharedCount; }',
            "customElements.define('x-client',Client);",
          ].join('\n')
        );
        const fx = await setup(t, files);
        const first = await fx.compare();
        const id = byTag(first, 'x-client').declarationEvidence.id;
        const previous = await fx.session.getMemberType(id, 'value');
        assert.equal(previous?.text, 'number');
        const {metadata, resolved} = await observe(
          fx,
          a,
          api.replace('count=1', "count='x'")
        );
        assert.deepEqual(metadata, [a]);
        assert.deepEqual(resolved, []);
        await assert.rejects(fx.session.getTypeText(previous.reference));
        await fx.compare();
        assert.equal(
          (await fx.session.getMemberType(id, 'value'))?.text,
          'string'
        );
      }
    );
  }

test('observed program rebinds a generic global registration affected through a type argument', async (t) => {
  const files = inputs();
  files.set(
    shared,
    'export class One extends HTMLElement {} export class Two extends HTMLElement {} export type Identity<T> = T;'
  );
  const source =
    "import {One,Two} from './shared.js'; export class Card extends HTMLElement { owner!: One } declare global { interface HTMLElementTagNameMap {'x-a':Card} }";
  files.set(a, source);
  files.set(
    register,
    "import type {Identity} from './shared.js'; declare global {interface HTMLElementTagNameMap {'x-chosen': Identity<HTMLElementTagNameMap['x-a']['owner']>}}"
  );
  const fx = await setup(t, files);
  assert.equal(byTag(await fx.compare(), 'x-chosen').declaration.name, 'One');
  for (const name of ['Two', 'One']) {
    const {result} = await observe(
      fx,
      a,
      source.replace('owner!: One', 'owner!: ' + name)
    );
    assert.equal(byTag(result, 'x-chosen').declaration.name, name);
    await fx.compare();
  }
});

test('observed program keeps the unchanged semantic owner of an external registration', async (t) => {
  const files = inputs();
  files.set(shared, 'export class Input extends HTMLElement { count=1; }');
  const source =
    "import {Input} from './shared.js'; customElements.define('x-input',Input); function f():void { const n=1; }";
  files.set(register, source);
  const fx = await setup(t, files);
  const initial = byTag(await fx.compare(), 'x-input');
  const id = initial.declarationEvidence.id;
  const previous = await fx.session.getMemberType(id, 'count');
  assert.equal(previous?.text, 'number');
  const {result} = await observe(fx, register, source.replace('n=1', 'n=2'));
  assert.equal(await fx.session.getTypeText(previous.reference), 'number');
  assert.equal(byTag(result, 'x-input'), initial);
  await fx.compare();
});

test('observed program checks unrelated tabs without a graph pass on a stable edit', async (t) => {
  const files = inputs();
  const extra = Array.from({length: 128}, (_, i) => '/src/extra' + i + '.ts');
  for (const [i, name] of extra.entries())
    files.set(
      name,
      `export class Extra${i} extends HTMLElement {} customElements.define('x-extra-${i}',Extra${i});`
    );
  files.set(
    config,
    JSON.stringify({...JSON.parse(settings()), files: [...roots, ...extra]})
  );
  const fx = await setup(t, files);
  await fx.session.enrich([
    byTag(await fx.session.collect(), 'x-input').declarationEvidence.id,
  ]);
  const prior = state(fx.session);
  const graph = prior.indexGraph ?? prior.graph;
  assert.ok(graph.modules.length > extra.length);
  const first = graph.modules[0];
  const scans = vi.fn(() => first);
  const entry = (prior as typeof prior & {index: RegistrationIndex}).index.get(
    byTag(await fx.session.collect(), 'x-extra-72').declarationEvidence.id
  )!;
  const sites = entry.registrations;
  const reads = vi.fn(() => sites);
  Object.defineProperty(entry, 'registrations', {
    configurable: true,
    get: reads,
  });
  Object.defineProperty(graph.modules, 0, {configurable: true, get: scans});
  const previousText = files.get(a)!;
  const text = previousText.replace('<x-button ', '<x-button title="edited" ');
  const {snapshotId: baseSnapshotId} = await fx.session.collect();
  files.set(a, text);
  const candidate = await fx.acquire([a]);
  let validated = false;
  await fx.context.refresh(
    async () => ({
      ...candidate,
      documentEdit: {fileName: a, baseSnapshotId, previousText, text},
      assertCurrent() {},
      async validate(_result, requiresSource) {
        scans.mockClear();
        assert.ok(requiresSource(shared));
        assert.ok(requiresSource(extra.at(-1)!));
        assert.equal(requiresSource('/other/app.ts'), false);
        assert.equal(requiresSource('/other/config.ts'), false);
        assert.equal(scans.mock.calls.length, 0);
        assert.equal(reads.mock.calls.length, 0);
        validated = true;
      },
    }),
    {observedEdit: true}
  );
  assert.ok(validated);
});

test('observed program projects each changed signature through a wide barrel using its own edge', async (t) => {
  const files = inputs();
  const barrel = '/src/all.d.ts';
  const leaves = Array.from({length: 64}, (_, i) => 'leaf' + i);
  for (const name of leaves)
    files.set(
      '/src/' + name + '.d.ts',
      "export type Current=HTMLElementTagNameMap['x-a'];"
    );
  files.set(
    barrel,
    leaves
      .map((name, i) => `export type {Current as T${i}} from './${name}.js';`)
      .join('\n')
  );
  files.set(a, "import type {T2} from './all.js'; export type Client=T2;");
  files.set(
    b,
    "import type {Unknown} from './all.js'; export type Independent=Unknown;"
  );
  const {session} = await setup(t, files);
  await session.collect();
  const snapshot = state(session);
  const graph = snapshot.indexGraph ?? snapshot.graph;
  const index = lookup(graph);
  const inputsByFile = new Map();
  for (const {fileName} of graph.modules) {
    const source = await snapshot.project.program.getSourceFile(fileName);
    if (source) inputsByFile.set(fileName, signatureInputs(source));
  }
  const dependencies = index.modules.get(barrel)!.dependencies;
  assert.equal(dependencies.length, leaves.length);
  const first = dependencies[0];
  const target = first.resolvedFileName;
  const reads = vi.fn(() => target);
  Object.defineProperty(first, 'resolvedFileName', {
    configurable: true,
    get: reads,
  });
  const users = signatureUsers(graph, inputsByFile);
  assert.ok(users.records.has(a));
  assert.ok(!users.records.has(b));
  assert.ok(reads.mock.calls.length <= 2, String(reads.mock.calls.length));
});

for (const mode of ['observed', 'unobserved'] as const)
  for (const route of ['directive', 'umd', 'off-graph', 'import'] as const) {
    test(
      mode + ' program updates global type exports via ' + route,
      async (t) => {
        const files = inputs();
        const api =
          'export class Card extends HTMLElement { count=1; }' +
          (route === 'import' || route === 'off-graph'
            ? ''
            : " declare global { interface HTMLElementTagNameMap { 'x-a':Card } }");
        const direct = route === 'import';
        const umd = route === 'umd';
        const indexed = route === 'directive';
        files.set(
          config,
          JSON.stringify({
            ...JSON.parse(
              settings({moduleDetection: 'legacy', allowUmdGlobalAccess: true})
            ),
            files: [a, b, ...(indexed ? ['/src/barrel.d.ts'] : [])],
          })
        );
        files.set(a, api);
        files.set(
          '/src/query.d.ts',
          "export type Current=HTMLElementTagNameMap['x-a']['count'];"
        );
        files.set(
          '/src/barrel.d.ts',
          route === 'off-graph'
            ? 'export type Current=number;'
            : "export type {Current} from './query.js';"
        );
        files.set(
          '/src/aliases.d.ts',
          umd
            ? "export as namespace DOMTypes; export type {Current as SharedCount} from './query.js';"
            : direct
              ? "type SharedCount=import('./a.js').Card['count'];"
              : "type SharedCount=import('./barrel.js').Current;"
        );
        files.set(
          b,
          [
            umd
              ? "import './aliases.js';"
              : '/// <reference path="./aliases.d.ts" />',
            'export class Client extends HTMLElement { value!: ' +
              (umd ? 'DOMTypes.' : '') +
              'SharedCount; }',
            "customElements.define('x-client',Client);",
          ].join('\n')
        );
        const fx = await setup(t, files);
        const id = byTag(await fx.compare(), 'x-client').declarationEvidence.id;
        const target = route === 'off-graph' ? '/src/barrel.d.ts' : a;
        const original = files.get(target)!;
        for (const [text, expected] of [
          [
            original
              .replace('count=1', "count='x'")
              .replace('Current=number', 'Current=string'),
            'string',
          ],
          [original, 'number'],
        ] as const) {
          const previous = await fx.session.getMemberType(id, 'value');
          assert.ok(previous && previous.text !== expected);
          if (mode === 'observed') await observe(fx, target, text);
          else {
            files.set(target, text);
            await fx.refresh();
          }
          await assert.rejects(fx.session.getTypeText(previous.reference));
          await fx.compare();
          assert.equal(
            (await fx.session.getMemberType(id, 'value'))?.text,
            expected
          );
        }
      }
    );
  }

test('unobserved program rechecks a redirected package under a global reference with stable membership', async (t) => {
  const files = inputs();
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({moduleDetection: 'legacy'})),
      files: [a],
    })
  );
  const pkg = '/src/node_modules/defs';
  const manifest = pkg + '/package.json';
  const select = (type: string) =>
    files.set(
      manifest,
      JSON.stringify({name: 'defs', types: './' + type + '.d.ts'})
    );
  select('number');
  for (const name of ['number', 'string']) {
    files.set(
      pkg + '/' + name + '.d.ts',
      'export type Current=' +
        name +
        '; export interface Fields { ' +
        name +
        'Field: Current; }'
    );
  }
  files.set(
    '/src/aliases.d.ts',
    "type SharedCount=import('defs').Current; type SharedFields=import('defs').Fields;"
  );
  files.set(
    a,
    [
      '/// <reference path="./node_modules/defs/number.d.ts" />',
      '/// <reference path="./node_modules/defs/string.d.ts" />',
      '/// <reference path="./aliases.d.ts" />',
      'export interface Card extends SharedFields {}',
      'export class Card extends HTMLElement { value!: SharedCount; }',
      "customElements.define('x-card', Card);",
    ].join('\n')
  );
  const fx = await setup(t, files);
  const id = byTag(await fx.compare(), 'x-card').declarationEvidence.id;
  const members = await suppliedSourceNames(state(fx.session).project.program);
  for (const expected of ['string', 'number']) {
    const prior = await fx.session.getMemberType(id, 'value');
    assert.equal(prior?.text, expected === 'string' ? 'number' : 'string');
    select(expected);
    await fx.refresh();
    assert.deepEqual(
      await suppliedSourceNames(state(fx.session).project.program),
      members
    );
    assert.ok(prior);
    await fx.compare();
    await assert.rejects(fx.session.getTypeText(prior.reference));
    assert.equal((await fx.session.getMemberType(id, 'value'))?.text, expected);
    const source = files.get(a)!;
    const work: AnalyzerWork = {counts: {}, decisions: [], paths: []};
    await withAnalyzerWork(work, () => observe(fx, a, source + '\n'));
    assert.equal(work.counts.referenceResolutions ?? 0, 0);
    assert.equal(work.counts.referenceFiles ?? 0, 0);
    await fx.compare();
  }
});

for (const sideEffect of [false, true])
  test(
    (sideEffect ? 'a side-effect-only' : 'a typed') +
      ' global reference vetoes a stale program after a package redirect outside the graph',
    async (t) => {
      const {root} = createTestProject(t.onTestFinished);
      const pkg = join(root, 'node_modules', 'defs');
      const dist = join(pkg, 'dist');
      const importer = join(root, 'aliases.d.ts');
      const manifest = join(pkg, 'package.json');
      await mkdir(dist, {recursive: true});
      await writeFile(join(dist, 'package.json'), '{}');
      for (const name of ['number', 'string']) {
        await writeFile(
          join(dist, name + '.d.ts'),
          sideEffect
            ? 'export {}; declare global { interface HTMLElement { ' +
                name +
                'Field: ' +
                name +
                '; } }'
            : 'export interface Fields { ' + name + 'Field: ' + name + '; }'
        );
      }
      const select = (type: string) =>
        writeFile(
          manifest,
          JSON.stringify({
            name: 'defs',
            type: 'module',
            exports: {
              '.': {
                require: './dist/' + type + '.d.ts',
                import: './dist/number.d.ts',
              },
            },
          })
        );
      await select('number');
      await writeFile(
        importer,
        sideEffect
          ? "import 'defs';"
          : "type SharedFields=import('defs', {with:{'resolution-mode':'require'}}).Fields;"
      );
      const files = inputs();
      files.set(
        config,
        JSON.stringify({
          ...JSON.parse(
            settings({
              moduleDetection: 'legacy',
              module: 'nodenext',
              moduleResolution: 'nodenext',
            })
          ),
          files: [a],
        })
      );
      files.set(
        a,
        [
          ...(sideEffect
            ? [importer]
            : [join(dist, 'number.d.ts'), join(dist, 'string.d.ts'), importer]
          ).map(
            (file) =>
              '/// <reference path="' + file.replaceAll('\\', '/') + '" />'
          ),
          sideEffect ? '' : 'export interface Card extends SharedFields {}',
          'export class Card extends HTMLElement {}',
          "customElements.define('x-card', Card);",
        ].join('\n')
      );
      const fx = await setup(t, files);
      const old = await fx.compare();
      const id = byTag(old, 'x-card').declarationEvidence.id;
      assert.equal(
        (await fx.session.getMemberType(id, 'numberField'))?.text,
        'number'
      );

      const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
      const source = files.get(a)!;
      await withAnalyzerWork(work, () => observe(fx, a, source + '\n'));
      assert.equal(work.counts.referenceResolutions ?? 0, 0);
      assert.equal(work.counts.referenceFiles ?? 0, 0);
      const prior = await fx.session.collect();
      const stale = await fx.acquire([a]);
      const attempt = (candidate: typeof stale) =>
        fx.context.refresh(async () => ({
          ...candidate,
          resolutionChanges: new Set([manifest]),
          metadataChanged(): never {
            throw new Error('lag');
          },
        }));
      await select('string');
      await assert.rejects(attempt(stale), /lag/);
      assert.equal(await fx.session.collect(), prior);
      assert.ok(old.resolutionFiles?.includes(manifest));
      assert.ok(!old.observedImporters?.includes(importer));
      await attempt(await fx.acquire([a]));
      await fx.compare();
      assert.equal(
        (await fx.session.getMemberType(id, 'stringField'))?.text,
        'string'
      );
      assert.equal(
        await fx.session.getMemberType(id, 'numberField'),
        undefined
      );
    }
  );

for (const reference of [
  "HTMLElementTagNameMap['x-a']",
  "ElementTagNameMap['x-a']",
  "ReturnType<typeof document.createElement<'x-a'>>",
])
  test(
    'observed program reclassifies a generic superclass whose type argument comes from ' +
      reference,
    async (t) => {
      const files = inputs();
      files.set(
        config,
        JSON.stringify({...JSON.parse(settings()), files: [a, b]})
      );
      if (reference.startsWith('ReturnType')) withGenericFactory(files);
      const card =
        "export class Card extends HTMLElement { owner!: HTMLElement; } declare global { interface HTMLElementTagNameMap {'x-a': Card} }";
      files.set(a, card);
      files.set(
        '/src/helper.d.ts',
        'export declare const Base: new <T extends object>() => T;'
      );
      files.set(
        b,
        [
          "import {Base} from './helper.js';",
          `export class Client extends Base<${reference}['owner']> {}`,
          "customElements.define('x-client',Client);",
        ].join('\n')
      );
      const fx = await setup(t, files);
      const old = await fx.compare();
      const component = byTag(old, 'x-client');
      for (const source of [
        card.replace('owner!: HTMLElement', 'owner!: {count:number}'),
        card,
      ]) {
        await observe(fx, a, source);
        await fx.compare();
      }
      assert.equal(byTag(old, 'x-client'), component);
    }
  );

test('unresolved relative lookup directories follow individual importers without expanding coverage', async (t) => {
  const files = inputs();
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({module: 'esnext', moduleResolution: 'bundler'})),
      files: [a, b],
    })
  );
  const left = "import '../future/left.js';";
  const right = "import '../future/right.js';";
  files.set(a, 'export const left = 1;');
  files.set(b, right);
  const fx = await setup(t, files);
  const first = await fx.compare();
  assert.deepEqual(first.lookupDirectories, ['/future']);
  assert.ok(
    !first.issues.some(
      (issue) => issue.fileName === b && issue.code === 'unresolved-module'
    )
  );
  assert.equal(
    (await fx.session.collect()).lookupDirectories,
    first.lookupDirectories
  );
  const initial = first.lookupDirectories;
  async function check(name: string, text: string, expected: string[]) {
    await observe(fx, name, text);
    const current = await fx.compare();
    assert.deepEqual(current.lookupDirectories, expected);
    assert.deepEqual(initial, ['/future']);
    return current;
  }
  await check(a, left, ['/future']);
  await check(b, 'export const right=1;', ['/future']);
  await check(a, 'export const left=1;', []);
  await check(a, left, ['/future']);
  const located = await check(a, "import '../other/missing.js';", ['/other']);
  assert.equal(
    located.issues.find((i) => i.code === 'unresolved-module')?.moduleSpecifier,
    '../other/missing.js'
  );
  await check(a, "import '../shared';", ['/', '/shared']);
  await check(a, '/// <reference path="../future.d.ts" />\nexport {};', ['/']);
  await check(a, '/// <reference types="../extras/kit" />\nexport {};', [
    '/extras',
    '/extras/kit',
  ]);
  await check(a, 'export {};', []);
});

test('a relative lookup through a reference-only declaration keeps its directory without a new coverage issue', async (t) => {
  const files = inputs();
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({moduleDetection: 'legacy'})),
      files: [a],
    })
  );
  files.set(
    a,
    '/// <reference path="./aliases.d.ts" />\nexport const example=1;'
  );
  files.set(
    '/src/aliases.d.ts',
    "type Missing=import('../types/new.js').Unknown;"
  );
  const fx = await setup(t, files);
  const current = await fx.compare();
  assert.ok(state(fx.session).references?.imports.has('/src/aliases.d.ts'));
  assert.ok(!current.observedImporters?.includes('/src/aliases.d.ts'));
  assert.deepEqual(current.lookupDirectories, ['/src', '/types']);
  const source = files.get(a)!;
  for (const text of [source + "\nimport './aliases.js';", source]) {
    await observe(fx, a, text);
    const next = await fx.compare();
    assert.deepEqual(
      new Set(next.lookupDirectories),
      new Set(['/src', '/types'])
    );
    assert.equal(
      !!state(fx.session).references?.imports.has('/src/aliases.d.ts'),
      text === source
    );
  }
  assert.ok(
    !current.issues.some((i) => i.moduleSpecifier === '../types/new.js')
  );
});

// The new file is present on disk but absent from the first TS7 lease.
// Each row exercises an actual resolver and a subsequent synchronized lease.
for (const [scenario, syntax, specifier, created] of [
  ['relative import', 'type', '../future.js', 'future.ts'],
  ['reference-only declaration', 'reference', '../future.js', 'future.ts'],
  ['directory import', 'type', '../future', 'future/index.ts'],
  ['dotted directory', 'commonjs', '../future.v2', 'future.v2/index.ts'],
  ['higher priority source', 'type', '../future.js', 'future.ts'],
  ['installed package', 'type', 'lib', 'node_modules/lib/index.d.ts'],
  [
    'scoped package',
    'type',
    '@scope/lib',
    'node_modules/@scope/lib/index.d.ts',
  ],
  ['single-file package', 'type', 'lib', 'node_modules/lib.d.ts'],
  [
    'single-file scoped package',
    'type',
    '@scope/lib',
    'node_modules/@scope/lib.d.ts',
  ],
  ['type directory', 'directive', '../future', 'future/index.d.ts'],
  ['shadowed type directory', 'directive', '../future', 'future.d.ts'],
  ['type file', 'directive', '../future', 'future.d.ts'],
  ['CommonJS file', 'commonjs', '../future', 'future.ts'],
  ['CommonJS package', 'package', '../future', 'future.ts'],
  ['dynamic ESM import', 'dynamic', '../future.js', 'future.ts'],
] as const) {
  test('a new source vetoes a stale lookup for a ' + scenario, async (t) => {
    const {root} = createTestProject(t.onTestFinished);
    const target = join(root, created);
    await mkdir(dirname(target), {recursive: true});
    await mkdir(join(root, 'src'));
    if (created.startsWith('node_modules/') && created.endsWith('index.d.ts'))
      await writeFile(join(dirname(target), 'package.json'), '{}');
    if (scenario === 'shadowed type directory') {
      await mkdir(join(root, 'future'));
      await writeFile(join(root, 'future', 'index.d.ts'), 'type Old = number;');
    }
    if (scenario === 'higher priority source')
      await writeFile(
        join(root, 'future.d.ts'),
        'export type Updated = number;'
      );
    if (syntax === 'package')
      await writeFile(
        join(root, 'package.json'),
        JSON.stringify({type: 'commonjs'})
      );

    const common = syntax === 'commonjs' || syntax === 'package';
    const node = common || syntax === 'dynamic';
    const file =
      syntax === 'package'
        ? 'aliases.ts'
        : node
          ? 'aliases.cts'
          : 'aliases.d.ts';
    const owner = join(root, 'src', file);
    const files = inputs();
    const compiler = node
      ? {module: 'nodenext', moduleResolution: 'nodenext'}
      : {};
    files.set(
      config,
      JSON.stringify({
        ...JSON.parse(settings({moduleDetection: 'legacy', ...compiler})),
        files: [a],
      })
    );
    const exported = 'export type Alias = ';
    const imported = `import('${specifier}')`;
    const source = {
      type: exported + imported + '.Updated;',
      reference: 'type Alias = ' + imported + '.Updated;',
      directive: `/// <reference types="${specifier}" />\ntype Alias = number;`,
      dynamic:
        'export const value = ' + imported + '; ' + exported + 'typeof value;',
      commonjs:
        `import {Updated} from '${specifier}'; ` + exported + 'Updated;',
      package: `import {Updated} from '${specifier}'; ` + exported + 'Updated;',
    };
    await writeFile(owner, source[syntax]);
    const path = owner.replaceAll('\\', '/');
    const js = path.replace(/(?:\.d)?\.ts$/, '.js').replace(/\.cts$/, '.cjs');
    const usage =
      syntax === 'reference' || syntax === 'directive'
        ? `/// <reference path="${path}" />\n`
        : `import type {Alias} from '${js}'; `;
    files.set(a, usage + 'export type Result = Alias;');

    const fx = await setup(t, files);
    const prior = await fx.compare();
    const watched = prior.lookupDirectories?.includes(dirname(target));
    const stale = await fx.acquire([a]);
    const attempt = (candidate: typeof stale) =>
      fx.context.refresh(async () => ({
        ...candidate,
        resolutionChanges: new Set([target]),
        metadataChanged(): never {
          throw new Error('lag');
        },
      }));
    await writeFile(target, 'export type Updated = string;');
    await assert.rejects(attempt(stale), /lag/);
    assert.equal(await fx.session.collect(), prior);

    assert.ok(watched);
    const current = await fx.acquire([a]);
    await attempt(current);
    const next = await fx.compare();
    assert.ok(
      !next.issues.some((issue) => issue.moduleSpecifier === specifier)
    );
    assert.ok(await current.project.program.getSourceFileMetadata(target));
    if (syntax === 'directive' && scenario === 'shadowed type directory') {
      const index = join(root, 'future', 'index.d.ts');
      const unchanged = await fx.acquire([a]);
      await writeFile(index, 'type Changed = number;');
      await fx.context.refresh(async () => ({
        ...unchanged,
        resolutionChanges: new Set([index]),
      }));
      await fx.compare();
    }
    if (syntax === 'reference' || syntax === 'directive') return;
    const edge = state(fx.session)
      .graph.modules.find((m) => m.fileName === owner)
      ?.dependencies.find((d) => d.moduleSpecifier === specifier);
    assert.equal(edge?.resolvedFileName, target);
    assert.equal(
      edge?.resolutionMode,
      common ? ModuleKind.CommonJS : ModuleKind.ESNext
    );
  });
}

test('relative lookup directory updates preserve package observations in the same importer', () => {
  function graph(name: string) {
    return {
      rootFiles: [a],
      unresolvedModules: [],
      modules: [
        {
          fileName: a,
          provenance: [],
          dependencies: [
            {
              moduleSpecifier: 'lit',
              resolutionMode: ModuleKind.ESNext as const,
            },
            {
              moduleSpecifier: '../' + name + '/index.js',
              resolutionMode: ModuleKind.ESNext as const,
            },
          ],
        },
      ],
    };
  }
  const before = graph('old');
  const same = observedResolutions(before);
  const next = graph('new');
  const after = updateResolutions(before, next, [a]);
  assert.equal(after.byImporter, same.byImporter);
  assert.equal(after.lookups, same.lookups);
  assert.deepEqual(after.directories.paths, ['/new']);
  assert.deepEqual(same.directories.paths, ['/old']);
  assert.deepEqual(after, observedResolutions(structuredClone(next)));
});

test('discovery rejects an uncommitted lookup directory change and can retry the same edit', async (t) => {
  const files = inputs();
  const before = "import '../old/alias.js';";
  const after = "import '../new/alias.js';";
  files.set(a, before);
  files.set(b, 'export {};');
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [a]}));
  const fx = await setup(t, files);
  const original = await fx.compare();
  assert.deepEqual(original.lookupDirectories, ['/old']);
  files.set(a, after);
  const candidate = await fx.acquire([a]);
  await assert.rejects(
    fx.context.refresh(
      async () => ({
        ...candidate,
        documentEdit: {
          fileName: a,
          text: after,
          previousText: before,
          baseSnapshotId: original.snapshotId,
        },
        assertCurrent() {},
        async validate(result) {
          assert.deepEqual(result.lookupDirectories, ['/new']);
          throw new Error('stale');
        },
      }),
      {observedEdit: true}
    ),
    /stale/
  );
  assert.equal(await fx.session.collect(), original);
  files.set(a, before);
  const {result} = await observe(fx, a, after);
  assert.deepEqual(result.lookupDirectories, ['/new']);
  assert.deepEqual(original.lookupDirectories, ['/old']);
  await fx.compare();
});

test('one additional package probes only its new paths regardless of importer size', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  await mkdir(join(root, 'node_modules'));
  function graph(count: number, directory: string) {
    const names = Array.from(
      {length: count},
      (_, index) => 'controls-' + index
    );
    const fileName = join(root, 'src', 'card.ts');
    return {
      rootFiles: [fileName],
      unresolvedModules: [],
      modules: [
        {
          fileName,
          provenance: [],
          dependencies: [
            ...names.map((moduleSpecifier) => ({
              moduleSpecifier,
              resolutionMode: ModuleKind.ESNext as const,
            })),
            {
              moduleSpecifier: '../' + directory,
              resolutionMode: ModuleKind.CommonJS as const,
              directoryManifest: join(root, directory, 'package.json'),
            },
          ],
        },
      ],
    };
  }
  const control: AnalyzerWork = {counts: {}, paths: [], decisions: []};
  withAnalyzerWork(control, () => observedResolutions(graph(1, 'two')));
  for (const size of [4, 256]) {
    const initial = graph(size, 'one');
    const first = observedResolutions(initial);
    const changed = graph(size, 'two');
    const added = graph(size + 1, 'two');
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    const updated = withAnalyzerWork(work, () =>
      updateResolutions(initial, changed, initial.rootFiles)
    );
    assert.equal(work.counts.packageProbes, 0);
    assert.deepEqual(updated, observedResolutions(structuredClone(changed)));
    assert.notEqual(updated.paths, first.paths);
    const more = withAnalyzerWork(work, () =>
      updateResolutions(changed, added, initial.rootFiles)
    );
    const checks = work.counts.packageProbes!;
    assert.ok(
      checks > 0 && checks <= control.counts.packageProbes!,
      String(checks)
    );
    assert.deepEqual(more, observedResolutions(structuredClone(added)));
    const prior = withAnalyzerWork(work, () =>
      updateResolutions(added, graph(size, 'one'), initial.rootFiles)
    );
    assert.equal(work.counts.packageProbes, checks);
    assert.deepEqual(prior, first);
  }
});

test('switching a Node package format rechecks static import mode and keeps dynamic import mode', async (t) => {
  const files = inputs();
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(
        settings({module: 'nodenext', moduleResolution: 'nodenext'})
      ),
      files: [a],
    })
  );
  const pkg = '/src/package.json';
  files.set(pkg, JSON.stringify({type: 'commonjs'}));
  files.set(
    a,
    "import {Static} from './feature'; export const dynamic = import('./feature.js'); export {Static};"
  );
  files.set('/src/feature.ts', 'export class Static {}');
  const fx = await setup(t, files);
  const modes = () =>
    state(fx.session)
      .graph.modules.find((m) => m.fileName === a)
      ?.dependencies.map((edge) => edge.resolutionMode);
  await fx.compare();
  assert.deepEqual(modes(), [ModuleKind.CommonJS, ModuleKind.ESNext]);
  for (const type of ['module', 'commonjs']) {
    files.set(pkg, JSON.stringify({type}));
    await fx.refresh();
    await fx.compare();
    assert.deepEqual(modes(), [
      type === 'module' ? ModuleKind.ESNext : ModuleKind.CommonJS,
      ModuleKind.ESNext,
    ]);
  }
});

for (const noResolve of [true, false]) {
  test(
    'a direct source requirement respects canonical case and noResolve ' +
      noResolve,
    async (t) => {
      const files = inputs();
      files.set(
        config,
        JSON.stringify({...JSON.parse(settings({noResolve})), files: [a]})
      );
      files.set(a, '/// <reference path="./Future.d.ts" />\nexport {};');
      const fx = await setup(t, files);
      await fx.compare();
      const candidate = await fx.acquire([a]);
      // Exercise a case-sensitive server independently of the test host.
      vi.spyOn(
        candidate.project.program,
        'getCanonicalFileName'
      ).mockImplementation((name: string) => name);
      let visited = false;
      await fx.context.refresh(async () => ({
        ...candidate,
        async validate(_result, requiresSource) {
          assert.equal(requiresSource('/src/Future.d.ts'), !noResolve);
          assert.equal(requiresSource('/src/future.d.ts'), false);
          visited = true;
        },
      }));
      assert.ok(visited);
    }
  );
}

test('an unrelated declaration in another case does not veto a synchronized type reference', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const target = join(root, 'future.d.ts');
  const files = inputs();
  files.set(config, JSON.stringify({...JSON.parse(settings()), files: [a]}));
  files.set(
    a,
    '/// <reference types="' +
      join(root, 'Future').replaceAll('\\', '/') +
      '" />\nexport {};'
  );
  const fx = await setup(t, files);
  await fx.compare();
  const candidate = await fx.acquire([a]);
  vi.spyOn(
    candidate.project.program,
    'getCanonicalFileName'
  ).mockImplementation((name: string) => name);
  await writeFile(target, 'type Extra = number;');
  await fx.context.refresh(async () => ({
    ...candidate,
    resolutionChanges: new Set([target]),
  }));
});

test('moving an alias between graphs never probes an unaffected reference package', async (t) => {
  const files = inputs();
  files.set(
    config,
    JSON.stringify({
      ...JSON.parse(settings({moduleDetection: 'legacy'})),
      files: [a],
    })
  );
  const source =
    '/// <reference path="./aliases.d.ts" />\n/// <reference path="./keep.d.ts" />\nexport {};';
  files.set(a, source);
  files.set(
    '/src/aliases.d.ts',
    "type Missing=import('../types/new.js').Unknown;"
  );
  files.set('/src/keep.d.ts', "type Keep=import('pkg').Value;");
  const fx = await setup(t, files);
  await fx.compare();
  for (const text of [source + "\nimport './aliases.js';", source]) {
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    await withAnalyzerWork(work, () => observe(fx, a, text));
    assert.equal(work.counts.packageProbes, 0);
    await fx.compare();
  }
});

test('one installed package search lives exactly as long as its directory has an importer', async (t) => {
  const {root} = createTestProject(t.onTestFinished);
  const pkg = join(root, 'node_modules', 'lib');
  await mkdir(join(root, 'node_modules'));
  function graph(...entries: string[]) {
    const rootFiles = entries.map((name) => join(root, name + '.ts'));
    const modules = rootFiles.map((fileName) => ({
      fileName,
      provenance: [],
      dependencies: [
        {moduleSpecifier: 'lib', resolutionMode: ModuleKind.ESNext as const},
        {
          moduleSpecifier: 'lib/extra',
          resolutionMode: ModuleKind.ESNext as const,
        },
      ],
    }));
    return {modules, rootFiles, unresolvedModules: []};
  }
  let current = graph('a');
  const first = observedResolutions(current);
  assert.ok(first.paths.includes(pkg));
  function step(next: ReturnType<typeof graph>, change: string) {
    const work: AnalyzerWork = {counts: {}, paths: [], decisions: []};
    const updated = withAnalyzerWork(work, () =>
      updateResolutions(current, next, [join(root, change + '.ts')])
    );
    assert.deepEqual(updated, observedResolutions(structuredClone(next)));
    current = next;
    return work.counts.packageProbes!;
  }
  assert.equal(step(graph('a', 'b'), 'b'), 0);
  assert.equal(step(graph('b'), 'a'), 0);
  assert.equal(step(graph(), 'b'), 0);
  await mkdir(pkg);
  const manifest = join(pkg, 'package.json');
  await writeFile(manifest, '{}');
  assert.ok(step(graph('a'), 'a') > 0);
  assert.ok(observedResolutions(current).paths.includes(manifest));
  assert.ok(!first.paths.includes(manifest));
});
