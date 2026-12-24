import assert from 'node:assert/strict';
import {vi, test} from 'vitest';
import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Program} from 'typescript/async';

import {createDiscoverySession} from '../dist/session/index.js';
import {isDeclarationLeaf} from '../dist/session/declaration-leaves.js';
import type {DiscoveryResult} from '../dist/contracts.js';

function namespace(body: string) {
  return 'declare namespace Data {\n' + body + '\n}\nexport = Data;';
}

test('declaration screening rejects potential edges and component evidence', () => {
  assert.ok(
    isDeclarationLeaf(
      namespace('/* import example */ interface Item { name:string }')
    )
  );
  for (const body of [
    'type Value = import("./other.js").Value;',
    'import T = require("./other");',
    'export * from "./other.js";',
    'interface HTMLElementTagNameMap {}',
    'interface HTMLElem\\u0065ntTagNameMap {}',
    'const dummy = class HTMLDivElement {}; class View extends HTMLDivElement {}',
    'class View<T> extends External {}',
    'namespace A { class Parent {} } namespace B { class View extends Parent {} }',
    '@element("x-view") class View {}',
    '/** @tagname x-view */ class View {}',
    'registry.define("x-view", View);',
    'class View { static observedAttributes:string[] }',
    'interface X { key: `invalid',
    '/* unfinished',
  ])
    assert.equal(isDeclarationLeaf(namespace(body)), false, body);
  assert.equal(isDeclarationLeaf(namespace('') + ' declare global {}'), false);
});

test('screened lazy indexing preserves external registrations, checker types and overlay transitions', async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'declaration-leaves-'))
  );
  t.onTestFinished(() => rm(root, {recursive: true, force: true}));
  const pkg = join(root, 'node_modules/contracts');
  await mkdir(pkg, {recursive: true});
  const configFileName = join(root, 'tsconfig.json');
  const app = join(root, 'app.ts');
  const leaf = join(pkg, 'types.d.ts');
  const text = namespace(
    'type Value = "ready";\n' + '// inert\n'.repeat(16000)
  );
  await writeFile(
    configFileName,
    JSON.stringify({
      compilerOptions: {module: 'nodenext', types: []},
      files: ['app.ts', 'register.ts'],
    })
  );
  await writeFile(
    join(pkg, 'package.json'),
    JSON.stringify({name: 'contracts', version: '1.0.0', types: 'index.d.ts'})
  );
  await writeFile(app, "export type {Value} from 'contracts/types.js';");
  await writeFile(
    join(root, 'register.ts'),
    "import {Widget} from 'contracts';export {Widget};customElements.define('x-widget',Widget);"
  );
  await writeFile(
    join(pkg, 'index.d.ts'),
    "export {Widget} from './widget.js';"
  );
  await writeFile(
    join(pkg, 'widget.d.ts'),
    "import Data = require('./types.js');export declare class Widget extends HTMLElement { value:Data.Value; }"
  );
  await writeFile(leaf, text);
  const original = Program.prototype.getSourceFile;
  let reads = 0;
  vi.spyOn(Program.prototype, 'getSourceFile').mockImplementation(function (
    this: Program,
    ...args: Parameters<typeof original>
  ) {
    if (args[0] === leaf) reads++;
    return original.apply(this, args);
  });
  async function collect(screen: boolean) {
    reads = 0;
    const session = await createDiscoverySession({
      mode: 'consumer',
      configFileName,
      currentDirectory: root,
      eagerness: 'lazy',
      ...(screen ? {} : {files: [{fileName: leaf, text}]}),
    });
    try {
      const summary = (result: DiscoveryResult) => ({
        components: result.components.map((c) => [
          c.declaration,
          c.consumerProvenance,
          c.analysis,
        ]),
        issues: result.issues,
        overlays: result.overlayFiles,
        active: result.containsOverlays,
      });
      const first = await session.collectScope([app]);
      assert.equal(first.containsOverlays, false);
      assert.equal(first.components.length, 1);
      const widget = first.components[0];
      assert.equal(widget.declaration.tagName, 'x-widget');
      assert.equal(reads === 0, screen);
      const id = widget.declarationEvidence.id;
      const enriched = await session.enrich([id]);
      const prior = await session.getMemberType(id, 'value');
      assert.equal(prior?.text, '"ready"');
      const overlay = text
        .replace('"ready"', 'number')
        .replace(
          'export = Data;',
          [
            "type Unresolved = import('./missing.js').T;",
            'declare class Added extends HTMLElement {}',
            'declare global { interface HTMLElementTagNameMap { "x-added":Added } }',
            'export = Data;',
          ].join('\n')
        );
      const updated = await session.update([{fileName: leaf, text: overlay}]);
      assert.equal(updated.containsOverlays, true);
      assert.ok(
        updated.issues.some(
          (i) =>
            i.fileName === leaf &&
            i.code === 'unresolved-module' &&
            i.message.includes('./missing.js')
        ),
        JSON.stringify(updated.issues)
      );
      assert.ok(
        updated.components.some((c) => c.declaration.tagName === 'x-added')
      );
      await session.enrich([id]);
      const current = await session.getMemberType(id, 'value');
      assert.equal(current?.text, 'number');
      assert.ok(prior && current);
      await assert.rejects(
        session.isAssignable(prior.reference, current.reference),
        /snapshot|project/i
      );
      const removed = await session.removeOverlays([leaf]);
      assert.equal(removed.containsOverlays, false);
      assert.deepEqual(removed.issues, []);
      assert.equal(removed.components.length, 1);
      await session.enrich([id]);
      assert.equal((await session.getMemberType(id, 'value'))?.text, '"ready"');
      return [first, enriched, updated, removed].map(summary);
    } finally {
      await session.dispose();
    }
  }
  assert.deepEqual(await collect(true), await collect(false));
});

for (const augment of [false, true])
  test(
    'external tag map with merged declaration, augmentation ' + augment,
    async (t) => {
      const root = await realpath(
        await mkdtemp(join(tmpdir(), 'merged-leaf-'))
      );
      t.onTestFinished(() => rm(root, {recursive: true, force: true}));
      const pkg = join(root, 'node_modules/contracts');
      await mkdir(pkg, {recursive: true});
      const configFileName = join(root, 'tsconfig.json');
      await writeFile(
        configFileName,
        JSON.stringify({
          compilerOptions: {module: 'nodenext', types: []},
          files: ['app.ts', 'register.ts'],
        })
      );
      const app = join(root, 'app.ts');
      await writeFile(app, 'export {};');
      const extra = 'interface View extends HTMLDivElement {}';
      const leaf = join(pkg, 'index.d.ts');
      const text = namespace(
        'class View { value:number } ' +
          (augment ? '' : extra) +
          '\n' +
          '// inert\n'.repeat(16000)
      );
      await writeFile(leaf, text);
      await writeFile(
        join(pkg, 'other.d.ts'),
        'export declare class Other extends HTMLElement { value:string }'
      );
      await writeFile(
        join(root, 'register.ts'),
        "import Data = require('contracts');import {Other} from 'contracts/other.js';customElements.define('x-view', Other);" +
          (augment ? "declare module 'contracts' {" + extra + '}' : '') +
          "declare global { interface HTMLElementTagNameMap { 'x-view': Data.View } }"
      );
      async function collect(screen: boolean) {
        const session = await createDiscoverySession({
          mode: 'consumer',
          configFileName,
          currentDirectory: root,
          eagerness: 'lazy',
          ...(screen ? {} : {files: [{fileName: leaf, text}]}),
        });
        try {
          const result = await session.collectScope([app]);
          const first = result.components[0].declarationEvidence.id;
          await session.enrich([first]);
          assert.equal(
            (await session.getMemberType(first, 'value'))?.text,
            'number'
          );
          return result.components.map((c) => [
            c.declaration.tagName,
            c.declaration.name,
          ]);
        } finally {
          await session.dispose();
        }
      }
      const expected = await collect(false);
      assert.deepEqual(expected, [
        ['x-view', 'View'],
        ['x-view', 'Other'],
      ]);
      assert.deepEqual(await collect(true), expected);
    }
  );
