import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {API, type Signature} from 'typescript/async';
import {createFileSystemLayer} from 'typescript/fs';
import {
  createEmbeddedDiscovery,
  ProjectContext,
  suppliedSourceNames,
} from '../dist/embedded.js';
import type {DiscoveryResult, LazyDiscoverySession} from '../dist/index.js';
import {ComponentCollector} from '../dist/semantics/collector.js';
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

async function setup(t: TestContext, files = inputs()) {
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
    return {snapshot, project, scope};
  }
  async function open(scope: string[]) {
    const context = new ProjectContext(api, 0, await acquire(scope));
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
  t.after(async () => {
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
    } finally {
      await cold.context.dispose();
    }
    return session.collect();
  }
  return {files, refresh, session, context, compare, acquire};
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
    const resolve = t.mock.method(
      supplied.project.program,
      'getResolvedModule'
    );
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
        .filter(({arguments: [file]}) => file === b)
        .map(({arguments: [, specifier]}) => specifier)
        .sort(),
      ['./missing.js', './other.js']
    );
    const calls = resolve.mock.callCount();
    const enriched = await session.enrich([
      byTag(retained, collectTiming ? 'x-input' : 'x-table').declarationEvidence
        .id,
    ]);
    assert.equal(enriched.observedImporters, retained.observedImporters);
    assert.equal(resolve.mock.callCount(), calls);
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
  const index = t.mock.method(RegistrationIndex.prototype, 'refresh');
  const collect = t.mock.method(ComponentCollector.prototype, 'collectClass');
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
    assert.equal(index.mock.callCount(), 1);
    assert.equal(collect.mock.callCount(), 3);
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
    const resolver = t.mock.method(
      Object.getPrototypeOf(state(session).memberTypes),
      'resolveReference'
    );
    const next = await refresh(scope);
    assert.equal(byTag(next, 'x-input'), input);
    assert.equal(resolver.mock.callCount(), 0);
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
    assert.equal(resolver.mock.callCount(), 3);
    resolver.mock.restore();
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
  const calls = t.mock.method(program, 'getSourceFileNames');
  const current = await suppliedSourceNames(program);
  assert.ok(Object.isFrozen(current));
  assert.notEqual(current, previous);

  await context.refresh(async () => next);
  assert.equal(
    await suppliedSourceNames(context.supplied!.project.program),
    current
  );
  assert.equal(calls.mock.callCount(), 1);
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
  const index = t.mock.method(RegistrationIndex.prototype, 'refresh');
  for (const text of [
    source.replace('@ready', '@re'),
    source.replace('<x-input', '<x-in'),
    source,
  ]) {
    files.set(a, text);
    const calls = index.mock.callCount();
    const result = await refresh();
    assert.equal(index.mock.callCount(), calls);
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
    const calls = index.mock.callCount();
    await refresh();
    assert.ok(index.mock.callCount() > calls);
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
  const calls = t.mock.method(
    old,
    'getSourceFile',
    async (file: Parameters<typeof read>[0]) => {
      outstanding++;
      try {
        controller.abort();
        return await read(file);
      } finally {
        outstanding--;
      }
    }
  );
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
  assert.ok(calls.mock.callCount() > 0);
  calls.mock.restore();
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
        const calls = t.mock.method(old, 'getSourceFile');
        await context.refresh(async (previous) => {
          assert.ok(calls.mock.calls.some((c) => c.arguments[0] === path));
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
