import assert from 'node:assert/strict';
import {vi, test} from 'vitest';
import {
  createDiscoverySession,
  type DiscoveryResult,
  type DiscoverySession,
  type LazyDiscoverySession,
} from '../dist/index.js';

const root = '/virtual/consumer.cts';
const path = '/virtual/lib/package.json';
const manifest = (main: string) => ({
  fileName: path,
  text: JSON.stringify({
    name: 'lib',
    type: 'module',
    main: './' + main + '.js',
  }),
});
const options = {
  mode: 'standalone' as const,
  currentDirectory: '/virtual',
  rootFiles: [root],
  files: [
    {
      fileName: root,
      text: "import lib = require('./lib'); export const E=lib.DirElement; export class Child extends lib.Base {} customElements.define('x-child',Child); export {Separate} from './other.js';",
    },
    {
      fileName: '/virtual/other.js',
      text: "export class Separate extends HTMLElement{} customElements.define('x-separate',Separate);",
    },
    ...['index', 'other', 'third'].map((name, i) => ({
      fileName: '/virtual/lib/' + name + '.js',
      text: `/** @fires ${name} - inherited */\nexport class Base extends HTMLElement { value=${i === 0 ? 1 : "'updated'"}; }\nexport class DirElement extends Base {} customElements.define('x-${name}',DirElement);`,
    })),
  ],
};
async function read(session: DiscoverySession, eagerness: string) {
  if (eagerness === 'lazy') {
    const lazy = session as LazyDiscoverySession;
    const result = await lazy.collectScope([root]);
    return lazy.enrich(result.components.map((c) => c.declarationEvidence.id));
  }
  return session.collect();
}
const tags = (r: DiscoveryResult) =>
  r.components.map((c) => c.declaration.tagName).sort();
const summary = (r: DiscoveryResult) =>
  r.components
    .map((c) => [
      c.declaration,
      c.registrations,
      c.consumerProvenance,
      c.analysis,
    ])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

for (const eagerness of ['eager', 'lazy'] as const) {
  for (const retain of ['none', 'import', 'root'] as const)
    test(
      eagerness +
        ' directory redirects and restores the original declaration, retained=' +
        retain,
      async (t) => {
        const files =
          retain === 'import'
            ? [
                ...options.files,
                {
                  fileName: '/virtual/keep.cts',
                  text: "import kept = require('./lib/index.js'); export const E=kept.DirElement;",
                },
              ]
            : options.files;
        const config = {
          ...options,
          files,
          rootFiles:
            retain === 'root'
              ? [root, '/virtual/lib/index.js']
              : retain === 'import'
                ? [root, '/virtual/keep.cts']
                : [root],
          eagerness,
        };
        const session = await createDiscoverySession(config);
        t.onTestFinished(() => session.dispose());
        const initial = await read(session, eagerness);
        const stable = initial.components.find(
          (c) => c.declaration.tagName === 'x-separate'
        );
        assert.ok(stable);
        assert.deepEqual(tags(initial), ['x-child', 'x-index', 'x-separate']);
        for (const name of ['other', 'third', 'index']) {
          const restored = name === 'index';
          if (restored) await session.removeOverlays([path]);
          else await session.update([manifest(name)]);
          const result = await read(session, eagerness);
          assert.deepEqual(
            tags(result),
            [
              'x-child',
              'x-' + name,
              'x-separate',
              ...(retain !== 'none' && !restored ? ['x-index'] : []),
            ].sort()
          );
          assert.equal(
            result.components.find(
              (c) => c.declaration.tagName === 'x-separate'
            ),
            stable
          );
          assert.deepEqual(tags(initial), ['x-child', 'x-index', 'x-separate']);
          const child = result.components.find(
            (c) => c.declaration.tagName === 'x-child'
          )!;
          assert.ok(
            child.declaration.events?.some((e) => e.name === name),
            JSON.stringify(child.declaration)
          );
          if (eagerness === 'lazy')
            assert.equal(
              (
                await (session as LazyDiscoverySession).getMemberType(
                  child.declarationEvidence.id,
                  'value'
                )
              )?.text,
              restored ? 'number' : 'string'
            );
          const fresh = await createDiscoverySession({
            ...config,
            files: restored ? files : [...files, manifest(name)],
          });
          try {
            const expected = await read(fresh, eagerness);
            assert.deepEqual(summary(result), summary(expected));
            assert.deepEqual(result.issues, expected.issues);
          } finally {
            await fresh.dispose();
          }
        }
      }
    );
}

test('a directory redirect retains unrelated local registrations and member references', async (t) => {
  const local = {
    fileName: '/virtual/local.ts',
    text: `export {};
      class Local<T = string> extends HTMLElement { value!: T }
      customElements.define('x-local', Local);`,
  };
  const session = await createDiscoverySession({
    ...options,
    eagerness: 'eager',
    rootFiles: [root, local.fileName],
    files: [...options.files, local],
  });
  t.onTestFinished(() => session.dispose());
  const owner = (result: DiscoveryResult) =>
    result.components.find(
      (component) => component.declaration.tagName === 'x-local'
    );
  const initial = owner(await session.collect());
  assert.ok(initial);
  const reference = initial.members.find(
    (member) => member.memberName === 'value'
  )?.type;
  assert.ok(reference);

  for (const update of [
    () => session.update([manifest('other')]),
    () => session.removeOverlays([path]),
  ]) {
    assert.equal(owner(await update()), initial);
    assert.equal(await session.getTypeText(reference), 'T');
  }
});

test('NodeNext ESM does not gain a CommonJS directory fallback', async (t) => {
  const fileName = '/virtual/app.mts';
  const session = await createDiscoverySession({
    ...options,
    rootFiles: [fileName],
    files: [...options.files, {fileName, text: "import './lib';"}],
  });
  t.onTestFinished(() => session.dispose());
  for (const result of [
    await session.collect(),
    await session.update([manifest('other')]),
  ]) {
    assert.deepEqual(tags(result), []);
    assert.deepEqual(
      result.issues.map((i) => [i.code, i.moduleSpecifier]),
      [['unresolved-module', './lib']]
    );
  }
});

for (const eagerness of ['eager', 'lazy'] as const)
  test(
    eagerness +
      ' follows changed registration sites without a declaration edit',
    async (t) => {
      const files = [
        {
          fileName: root,
          text: "import lib = require('./lib'); export { Shared } from './shared.js';",
        },
        {
          fileName: '/virtual/shared.js',
          text: 'export class Shared extends HTMLElement { value=1; }',
        },
        ...['index', 'other', 'third'].map((name) => ({
          fileName: '/virtual/lib/' + name + '.js',
          text:
            name === 'third'
              ? 'export {};'
              : "import { Shared } from '../shared.js'; customElements.define('x-" +
                name +
                "',Shared);",
        })),
      ];
      const session = await createDiscoverySession({
        ...options,
        eagerness,
        files,
      });
      t.onTestFinished(() => session.dispose());
      const first = await read(session, eagerness);
      assert.deepEqual(tags(first), ['x-index']);
      for (const name of ['other', 'third']) {
        await session.update([manifest(name)]);
        const result = await read(session, eagerness);
        assert.deepEqual(tags(result), name === 'third' ? [] : ['x-other']);
        const fresh = await createDiscoverySession({
          ...options,
          eagerness,
          files: [...files, manifest(name)],
        });
        try {
          assert.deepEqual(
            summary(result),
            summary(await read(fresh, eagerness))
          );
        } finally {
          await fresh.dispose();
        }
        assert.deepEqual(tags(first), ['x-index']);
      }
    }
  );

for (const eagerness of ['eager', 'lazy'] as const)
  test(
    eagerness + ' direct require redirects a chain of re-exports',
    async (t) => {
      const files = [
        {
          fileName: root,
          text: "const lib=require('./lib'); export const Element=lib.Shared;",
        },
        ...['index', 'other'].map((name) => ({
          fileName: '/virtual/lib/' + name + '.js',
          text: "export {Shared} from '../barrel.js';",
        })),
        {
          fileName: '/virtual/barrel.js',
          text: "export {Shared} from './shared.js';",
        },
        {
          fileName: '/virtual/shared.js',
          text: "export class Shared extends HTMLElement {} customElements.define('x-shared',Shared);",
        },
      ];
      const session = await createDiscoverySession({
        ...options,
        eagerness,
        files,
      });
      t.onTestFinished(() => session.dispose());
      const initial = await read(session, eagerness);
      const before = structuredClone(summary(initial));
      assert.deepEqual(tags(initial), ['x-shared']);
      await session.update([manifest('other')]);
      const current = await read(session, eagerness);
      const fresh = await createDiscoverySession({
        ...options,
        eagerness,
        files: [...files, manifest('other')],
      });
      t.onTestFinished(() => fresh.dispose());
      const expected = await read(fresh, eagerness);
      assert.ok(
        expected.components[0]?.consumerProvenance?.some((p) =>
          p.module.endsWith('/other.js')
        )
      );
      assert.deepEqual(summary(current), summary(expected));
      assert.deepEqual(summary(initial), before);
    }
  );

test('cancelled redirect cannot poison inherited documentation on the next edit', async (t) => {
  const session = await createDiscoverySession(options);
  t.onTestFinished(() => session.dispose());
  const first = await session.collect();
  const controller = new AbortController();
  const {BaseDocumentationCache} =
    await import('../dist/discovery/base-documentation-cache.js');
  const readBase = BaseDocumentationCache.prototype.collectBaseDocumentation;
  const hook = vi
    .spyOn(BaseDocumentationCache.prototype, 'collectBaseDocumentation')
    .mockImplementation(async function (
      this: InstanceType<typeof BaseDocumentationCache>,
      ...args: Parameters<typeof readBase>
    ) {
      const links = await readBase.apply(this, args);
      if (args[1].endsWith('#Child')) controller.abort();
      return links;
    });
  await assert.rejects(
    session.update([manifest('other')], {signal: controller.signal}),
    {name: 'AbortError'}
  );
  hook.mockRestore();
  assert.equal(await session.collect(), first);
  const index = options.files.find((f) => f.fileName.endsWith('/index.js'))!;
  const result = await session.update([
    {...index, text: index.text.replace('@fires index', '@fires edited')},
  ]);
  const child = result.components.find(
    (c) => c.declaration.tagName === 'x-child'
  )!;
  assert.ok(
    child.declaration.events?.some((e) => e.name === 'edited'),
    JSON.stringify(child.declaration)
  );
});
