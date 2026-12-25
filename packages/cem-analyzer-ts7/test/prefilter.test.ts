import assert from 'node:assert/strict';
import {test} from 'vitest';

import dedent from 'ts-dedent';
import {ScriptTarget} from 'typescript/ast';
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  type RawCompilerOptions,
} from 'typescript/async';
import {createFileSystemLayer} from 'typescript/fs';

import {createDiscoverySession} from '../dist/index.js';
import type {DiscoveryResult, ProjectIdentity} from '../dist/contracts.js';
import {createDiscoveryResult} from '../dist/discovery/index.js';
import type {ModuleGraph} from '../dist/graph/index.js';
import {createSnapshotServices} from '../dist/semantics/index.js';

const compilerOptions: RawCompilerOptions = {
  strict: true,
  target: ScriptTarget.ESNext,
  module: ModuleKind.NodeNext,
  moduleResolution: ModuleResolutionKind.NodeNext,
  types: [],
  skipLibCheck: true,
  allowJs: true,
  checkJs: false,
  maxNodeModuleJsDepth: 0,
  experimentalDecorators: true,
};

const project: ProjectIdentity = {
  id: 'prefilter-test',
  currentDirectory: '/virtual',
};

const files: Record<string, string> = {
  '/virtual/node_modules/lit/package.json': JSON.stringify({
    name: 'lit',
    type: 'module',
    exports: {'.': './index.d.ts', './decorators': './decorators.d.ts'},
  }),
  '/virtual/node_modules/lit/index.d.ts':
    'export declare class LitElement extends HTMLElement {}',
  '/virtual/node_modules/lit/decorators.d.ts': dedent`
    export declare function customElement(tagName: string): any;
    export declare function property(options?: {attribute?: string | boolean; reflect?: boolean}): any;
    export declare function state(): any;
  `,
  '/virtual/index.ts': dedent`
    import {LitElement} from 'lit';
    import {customElement, property} from 'lit/decorators';
    export {VanillaElement as RenamedElement} from './vanilla.js';
    @customElement('x-lit')
    export class LitComponent extends LitElement {
      @property({type: Number}) count = 0;
    }
    export class PlainService {
      value = 1;
    }
    export class HelperUtil {
      compute(): number {
        return 2;
      }
    }
  `,
  '/virtual/vanilla.ts': dedent`
    export class VanillaElement extends HTMLElement {
      label = 'x';
    }
    customElements.define('x-vanilla', VanillaElement);
    export class NotAComponent {
      data = 'y';
    }
    class LocalList<T> extends HTMLElement { items!: T[]; }
    customElements.define('x-local', LocalList);
    class Unregistered extends HTMLElement {}
    /** @ignore */
    class Ignored extends HTMLElement {}
    customElements.define('x-ignored', Ignored);
  `,
};

const rootFiles = ['/virtual/index.ts', '/virtual/vanilla.ts'];

function projectResult(result: DiscoveryResult) {
  return {
    issues: result.issues,
    components: result.components
      .map((component) => ({
        declaration: component.declaration,
        declarationEvidence: component.declarationEvidence,
        registrations: component.registrations,
        members: component.members.map((member) => ({
          memberName: member.memberName,
          declaration: member.declaration,
        })),
        analysis: component.analysis,
      }))
      .sort((a, b) =>
        a.declarationEvidence.id.localeCompare(b.declarationEvidence.id)
      ),
  };
}

test('pre-filtered and unfiltered collection discover identical components', async () => {
  const api = new API({cwd: '/virtual', runExternalCode: false});
  const snapshot = await api.createSnapshot({
    fileSystem: createFileSystemLayer(Object.entries(files), {}),
    createPrograms: [{rootFiles, compilerOptions}],
  });
  try {
    const analysisProject = snapshot.operation.createdPrograms![0].getProject();
    const graph: ModuleGraph = {
      rootFiles,
      modules: rootFiles.map((fileName) => ({
        fileName,
        provenance: [],
        dependencies: [],
      })),
      unresolvedModules: [],
    };
    const services = createSnapshotServices({
      program: analysisProject.program,
      project,
      snapshotId: 'snapshot-prefilter',
    });
    const filtered = await createDiscoveryResult(1, graph, [], services);
    const unfiltered = await createDiscoveryResult(
      1,
      graph,
      [],
      services,
      undefined,
      {filterCandidates: false}
    );

    assert.deepEqual(
      filtered.components.map((c) => c.declaration.name).sort(),
      ['LitComponent', 'LocalList', 'VanillaElement']
    );
    assert.deepEqual(projectResult(filtered), projectResult(unfiltered));
  } finally {
    await snapshot.dispose();
    await api.close();
  }
});

test('eager local owners follow export and registration edits without inventing provenance', async (t) => {
  const fileName = '/virtual/local.ts';
  const base = `export {};
class List<T = string> extends HTMLElement { items!: T[]; }`;
  const local = base + "\ncustomElements.define('x-list', List);";
  const exported = local + '\nexport {List as PublicList};';
  const open = (text: string) =>
    createDiscoverySession({
      mode: 'standalone',
      eagerness: 'eager',
      currentDirectory: '/virtual',
      rootFiles: [fileName],
      files: [{fileName, text}],
    });
  const session = await open(local);
  t.onTestFinished(() => session.dispose());
  let result = await session.collect();

  for (const [step, text] of [local, exported, local, base, local].entries()) {
    if (step) {
      result = await session.update([{fileName, text}]);
    }

    const fresh = await open(text);
    try {
      assert.deepEqual(
        projectResult(result),
        projectResult(await fresh.collect())
      );
    } finally {
      await fresh.dispose();
    }

    assert.equal(result.components.length, text === base ? 0 : 1);
    const [record] = result.components;
    if (record) {
      assert.equal(record.hasTypeParameters, true);
      assert.deepEqual(
        record.registrations.map((item) => item.tagName),
        ['x-list']
      );
      assert.deepEqual(
        record.consumerProvenance?.map((item) => item.exportName) ?? [],
        text === exported ? ['PublicList'] : []
      );
    }
  }
});

test('candidate filtering skips non-component exported classes', async () => {
  const api = new API({cwd: '/virtual', runExternalCode: false});
  const snapshot = await api.createSnapshot({
    fileSystem: createFileSystemLayer(Object.entries(files), {}),
    createPrograms: [{rootFiles, compilerOptions}],
  });
  try {
    const analysisProject = snapshot.operation.createdPrograms![0].getProject();
    const services = createSnapshotServices({
      program: analysisProject.program,
      project,
      snapshotId: 'snapshot-prefilter',
    });
    const all = await services.collector.collectSourceFile('/virtual/index.ts');
    assert.deepEqual(
      all.map((component) => component.declaration.name).sort(),
      ['HelperUtil', 'LitComponent', 'PlainService', 'VanillaElement']
    );

    const candidates = new Set(['/virtual/index.ts#LitComponent']);
    const filtered = await services.collector.collectSourceFile(
      '/virtual/index.ts',
      {
        candidates,
      }
    );
    assert.deepEqual(
      filtered.map((component) => component.declaration.name),
      ['LitComponent']
    );
  } finally {
    await snapshot.dispose();
    await api.close();
  }
});

test('standalone discovery compares expressions with Lit and vanilla member targets', async () => {
  const consumer = '/virtual/consumer.ts';
  const text = 'const value: number = 1;';
  const session = await createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: [...rootFiles, consumer],
    files: [
      ...Object.entries(files).map(([fileName, text]) => ({fileName, text})),
      {fileName: consumer, text},
    ],
  });

  try {
    const result = await session.collect();
    const expression = await session.getTypeAtPosition(
      consumer,
      text.indexOf('value')
    );
    assert.ok(expression);
    for (const [tag, name, expected] of [
      ['x-lit', 'count', true],
      ['x-vanilla', 'label', false],
    ] as const) {
      const component = result.components.find((record) =>
        record.registrations.some(
          (registration) => registration.tagName === tag
        )
      );
      const target = component?.members.find(
        (member) => member.memberName === name
      )?.writeType;
      assert.ok(target, tag);
      assert.equal(await session.isAssignable(expression, target), expected);
    }
  } finally {
    await session.dispose();
  }
  await assert.rejects(session.collect(), /disposed/);
});
